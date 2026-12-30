import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject, of } from 'rxjs';
import { catchError, finalize, map, tap } from 'rxjs/operators';
import { AppConfigService } from './app-config.service';

export interface GoogleCalendarStatus {
    enabled: boolean;
    configured: boolean;
    connected: boolean;
    googleEmail: string | null;
    calendarId: string;
    calendarName: string;
    calendarMode: 'primary' | 'dedicated';
    syncScope: 'all' | 'assigned';
    syncEnabled: boolean;
    lastSyncedAt: string | null;
    lastError: string | null;
    syncedTaskCount: number;
}

export interface GoogleCalendarAdminConfig {
    enabled: boolean;
    configured: boolean;
    clientId: string;
    hasClientSecret: boolean;
    maskedClientSecret?: string;
    redirectUri: string;
    defaultRedirectUri: string;
}

export interface GoogleCalendarSyncResult {
    status: string;
    pulled: {
        created: number;
        updated: number;
        unscheduled: number;
    };
    pushed: number;
    lastSyncedAt: string;
}

@Injectable({
    providedIn: 'root'
})
export class GoogleCalendarService {
    private http = inject(HttpClient);
    private appConfig = inject(AppConfigService);

    private get API_BASE(): string {
        return `${this.appConfig.apiUrl()}/google-calendar`;
    }

    public status = signal<GoogleCalendarStatus | null>(null);
    public isSyncing = signal<boolean>(false);
    public isConnecting = signal<boolean>(false);

    private oauthCompletedSubject = new Subject<{ success: boolean; message: string; email?: string }>();
    public oauthCompleted$ = this.oauthCompletedSubject.asObservable();

    private lastSilentSyncMs = 0;

    loadStatus(): Observable<GoogleCalendarStatus | null> {
        return this.http.get<any>(`${this.API_BASE}/status.php`).pipe(
            map((res): GoogleCalendarStatus => ({
                enabled: res?.enabled !== undefined ? !!res.enabled : true,
                configured: !!res?.configured,
                connected: !!res?.connected,
                googleEmail: res?.googleEmail ?? null,
                calendarId: res?.calendarId || 'primary',
                calendarName: res?.calendarName || 'Primary Calendar',
                calendarMode: res?.calendarMode === 'dedicated' ? 'dedicated' : 'primary',
                syncScope: res?.syncScope === 'assigned' ? 'assigned' : 'all',
                syncEnabled: !!res?.syncEnabled,
                lastSyncedAt: res?.lastSyncedAt ?? null,
                lastError: res?.lastError ?? null,
                syncedTaskCount: Number(res?.syncedTaskCount ?? 0)
            })),
            tap((s) => this.status.set(s)),
            catchError(() => of(null))
        );
    }

    getAdminConfig(): Observable<GoogleCalendarAdminConfig> {
        return this.http.get<GoogleCalendarAdminConfig>(`${this.API_BASE}/admin_config.php`);
    }

    saveAdminConfig(payload: { clientId?: string; clientSecret?: string; redirectUri?: string; enabled?: boolean; toggleOnly?: boolean }): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/admin_config.php`, payload).pipe(
            tap(() => {
                this.loadStatus().subscribe();
            })
        );
    }

    connect(): Observable<{ authUrl: string }> {
        this.isConnecting.set(true);
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        return this.http.get<{ authUrl: string }>(
            `${this.API_BASE}/auth_url.php?origin=${encodeURIComponent(origin)}`
        ).pipe(
            tap((res) => {
                if (res?.authUrl) {
                    this.openOAuthWindow(res.authUrl);
                } else {
                    this.isConnecting.set(false);
                }
            }),
            catchError((err) => {
                this.isConnecting.set(false);
                throw err;
            })
        );
    }

    private openOAuthWindow(authUrl: string) {
        if (typeof window === 'undefined') {
            this.isConnecting.set(false);
            return;
        }

        const isNative = !!(window as any).Capacitor?.isNativePlatform?.();
        if (isNative) {
            window.location.href = authUrl;
            return;
        }

        const width = 520;
        const height = 660;
        const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
        const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
        const popup = window.open(
            authUrl,
            'bva_google_calendar_oauth',
            `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
        );

        if (!popup || popup.closed) {
            // Fallback to full-page redirect when popup blocker prevents opening
            window.location.href = authUrl;
            return;
        }

        let handled = false;
        let expectedApiOrigin = '';
        try {
            expectedApiOrigin = new URL(this.appConfig.apiUrl()).origin;
        } catch {
            expectedApiOrigin = '';
        }

        const cleanup = () => {
            window.removeEventListener('message', onMessage);
            clearInterval(pollTimer);
        };

        const onMessage = (event: MessageEvent) => {
            if (expectedApiOrigin && event.origin !== expectedApiOrigin && event.origin !== window.location.origin) {
                return;
            }
            if (event.data?.type !== 'GCAL_OAUTH_RESULT') {
                return;
            }
            handled = true;
            cleanup();
            this.isConnecting.set(false);
            this.loadStatus().subscribe();
            this.oauthCompletedSubject.next({
                success: !!event.data.success,
                message: event.data.message || '',
                email: event.data.email || ''
            });
        };

        window.addEventListener('message', onMessage);

        const pollTimer = setInterval(() => {
            if (popup.closed) {
                cleanup();
                if (!handled) {
                    this.isConnecting.set(false);
                    this.loadStatus().subscribe();
                }
            }
        }, 500);
    }

    syncNow(silent: boolean = false): Observable<GoogleCalendarSyncResult | null> {
        const now = Date.now();
        if (silent) {
            if (this.isSyncing() || now - this.lastSilentSyncMs < 25000) {
                return of(null);
            }
        }
        this.lastSilentSyncMs = now;
        this.isSyncing.set(true);

        return this.http.post<GoogleCalendarSyncResult>(`${this.API_BASE}/sync.php`, { pushMissing: true }).pipe(
            tap(() => {
                this.loadStatus().subscribe();
            }),
            catchError((err) => {
                this.loadStatus().subscribe();
                if (silent) {
                    return of(null);
                }
                throw err;
            }),
            finalize(() => this.isSyncing.set(false))
        );
    }

    updatePreferences(prefs: {
        calendarMode?: 'primary' | 'dedicated';
        syncScope?: 'all' | 'assigned';
        syncEnabled?: boolean;
    }): Observable<any> {
        this.isSyncing.set(true);
        return this.http.post<any>(`${this.API_BASE}/preferences.php`, prefs).pipe(
            tap(() => {
                this.loadStatus().subscribe();
            }),
            finalize(() => this.isSyncing.set(false))
        );
    }

    disconnect(removeEvents: boolean = false): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/disconnect.php`, { removeEvents }).pipe(
            tap(() => {
                this.loadStatus().subscribe();
            })
        );
    }

    hasPulledChanges(res: GoogleCalendarSyncResult | null): boolean {
        if (!res || !res.pulled) return false;
        return (res.pulled.created || 0) + (res.pulled.updated || 0) + (res.pulled.unscheduled || 0) > 0;
    }
}
