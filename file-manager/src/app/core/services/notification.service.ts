import { Injectable, inject, signal, effect, computed, NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { AuthService } from './auth.service';
import { AppConfigService } from './app-config.service';
import { ToastService } from './toast.service';
import { interval, switchMap, filter, of, catchError, tap, Observable } from 'rxjs';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Notification } from '../utils/notification.util';
import {
  urlBase64ToUint8Array,
  resolveNotificationTitle,
  resolveNotificationRoute,
} from '../utils/notification.util';

export type { Notification };
export { urlBase64ToUint8Array, resolveNotificationTitle, resolveNotificationRoute };

export interface LiveNotificationPopup {
  id: number | string;
  title: string;
  message: string;
  type: string;
  actionUrl?: string | null;
  relatedId?: string | null;
  referenceId?: number | string | null;
  parentId?: string | null;
  createdAt: any;
}

export interface BroadcastRequest {
  title: string;
  message: string;
  targetMode: 'all' | 'selected' | 'admins' | 'hierarchy' | 'self';
  targetUserIds?: string[];
  actionUrl?: string;
  type?: string;
}

export interface PushStatsResponse {
  status: string;
  totalUsers: number;
  subscribedUsers: number;
  activeDevices: number;
  recentBroadcasts: Array<{
    id: number;
    title: string;
    message: string;
    type: string;
    actionUrl?: string | null;
    senderName: string;
    recipientCount: number;
    sentAt: string;
  }>;
}

@Injectable({
  providedIn: 'root',
})
export class NotificationService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private appConfig = inject(AppConfigService);
  private router = inject(Router);
  private titleService = inject(Title);
  private zone = inject(NgZone);

  private readonly OPT_IN_DISMISSED_PREFIX = 'notif_optin_dismissed_';
  private readonly SOUND_PREF_KEY = 'notif_sound_enabled';

  private get API_BASE(): string {
    return `${this.appConfig.apiUrl()}/notifications`;
  }

  notifications = signal<Notification[]>([]);
  unreadCount = signal(0);
  livePopups = signal<LiveNotificationPopup[]>([]);

  // OneSignal-style push state signals
  isSecureContext = signal<boolean>(typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false);
  pushSupported = signal<boolean>(
    typeof window !== 'undefined' &&
      Boolean(window.isSecureContext) &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
  );
  permissionState = signal<NotificationPermission | 'unsupported'>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  isSubscribed = signal<boolean>(false);
  isSubscribing = signal<boolean>(false);
  optInDismissed = signal<boolean>(false);
  soundEnabled = signal<boolean>(this.readInitialSoundPref());

  readonly showOptInBanner = computed(() => {
    const user = this.auth.currentUser();
    if (!user) return false;
    if (!this.appConfig.notificationSettings().showOptInPrompt) return false;
    if (this.optInDismissed()) return false;
    if (!this.pushSupported()) return false;
    return this.permissionState() === 'default' || (this.permissionState() === 'granted' && !this.isSubscribed());
  });

  readonly pushStatusLabel = computed(() => {
    if (!this.isSecureContext()) {
      return 'Live Alerts Active (HTTP Intranet)';
    }
    if (!this.pushSupported()) {
      return 'Live Alerts Active';
    }
    if (this.permissionState() === 'denied') {
      return 'Browser Push Blocked';
    }
    if (this.isSubscribed() && this.permissionState() === 'granted') {
      return 'Web Push Active';
    }
    return 'Enable Desktop Push';
  });

  private shownNotificationIds = new Set<string>();
  private hasCompletedInitialFetch = false;
  private lastUserId: string | null = null;
  private swListenerAttached = false;
  private pollTickCount = 0;

  constructor() {
    if (Capacitor.isNativePlatform()) {
      LocalNotifications.requestPermissions();
    }

    this.attachServiceWorkerListener();

    // Poll faster while visible (10s default), slower while hidden (25s) so intranet HTTP stays near-real-time
    const basePollMs = this.appConfig.notificationSettings().pollIntervalMs || 10000;
    interval(basePollMs)
      .pipe(
        filter(() => !!this.auth.currentUser()),
        filter(() => {
          this.pollTickCount++;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            return this.pollTickCount % 3 === 0;
          }
          return true;
        }),
        switchMap(() => this.fetchNotifications())
      )
      .subscribe();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.auth.currentUser()) {
          this.refreshPermissionState();
          this.fetchNotifications().subscribe();
        }
      });
    }

    // React to user login/logout changes
    effect(() => {
      const user = this.auth.currentUser();
      if (user) {
        const userChanged = this.lastUserId !== user.id;
        if (userChanged) {
          this.lastUserId = user.id;
          this.hasCompletedInitialFetch = false;
          this.shownNotificationIds.clear();
          this.livePopups.set([]);
          this.optInDismissed.set(localStorage.getItem(`${this.OPT_IN_DISMISSED_PREFIX}${user.id}`) === '1');
          this.syncExistingSubscriptionForUser(user.id);
        }
        this.fetchNotifications().subscribe();
      } else {
        this.lastUserId = null;
        this.hasCompletedInitialFetch = false;
        this.shownNotificationIds.clear();
        this.notifications.set([]);
        this.unreadCount.set(0);
        this.livePopups.set([]);
        this.isSubscribed.set(false);
      }
    });
  }

  private readInitialSoundPref(): boolean {
    if (typeof localStorage === 'undefined') return true;
    const saved = localStorage.getItem(this.SOUND_PREF_KEY);
    if (saved !== null) return saved === '1';
    return this.appConfig.notificationSettings().soundEnabled;
  }

  toggleSound(): void {
    const next = !this.soundEnabled();
    this.soundEnabled.set(next);
    localStorage.setItem(this.SOUND_PREF_KEY, next ? '1' : '0');
  }

  dismissOptInBanner(): void {
    this.optInDismissed.set(true);
    const user = this.auth.currentUser();
    if (user) {
      localStorage.setItem(`${this.OPT_IN_DISMISSED_PREFIX}${user.id}`, '1');
    }
  }

  refreshPermissionState(): void {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      this.permissionState.set(Notification.permission);
    }
  }

  private attachServiceWorkerListener(): void {
    if (this.swListenerAttached || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    this.swListenerAttached = true;

    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const payload = event.data;
      if (!payload) return;

      this.zone.run(() => {
        if (payload.type === 'PUSH_RECEIVED' && payload.notification) {
          const n = payload.notification;
          if (n.id !== undefined && n.id !== null) {
            this.shownNotificationIds.add(String(n.id));
          }
          this.enqueueLivePopup({
            id: n.id || `push_${Date.now()}`,
            title: resolveNotificationTitle(n, this.appConfig.appName()),
            message: n.body || n.message || '',
            type: n.type || 'Info',
            actionUrl: n.actionUrl || null,
            relatedId: n.relatedId || null,
            referenceId: n.referenceId || null,
            createdAt: n.createdAt || new Date().toISOString(),
          });
          this.playNotificationSound();
          this.fetchNotifications().subscribe();
        } else if (payload.type === 'NOTIFICATION_CLICKED' && payload.data) {
          this.navigateToNotification(payload.data);
        }
      });
    });
  }

  private async getPushRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (!this.pushSupported()) return null;
    try {
      const existing = await navigator.serviceWorker.getRegistration();
      const scriptUrl = existing?.active?.scriptURL || existing?.installing?.scriptURL || existing?.waiting?.scriptURL || '';
      if (!existing || !scriptUrl.endsWith('sw-push.js')) {
        await navigator.serviceWorker.register('sw-push.js');
      }
      return await navigator.serviceWorker.ready;
    } catch {
      return null;
    }
  }

  private keysMatch(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
    if (!a || a.byteLength !== b.byteLength) return false;
    const viewA = new Uint8Array(a);
    for (let i = 0; i < b.length; i++) {
      if (viewA[i] !== b[i]) return false;
    }
    return true;
  }

  private async ensureSyncedPushSubscription(reg: ServiceWorkerRegistration): Promise<PushSubscription | null> {
    const vapidRes = await this.http
      .get<{ status: string; publicKey: string }>(`${this.API_BASE}/vapid_public_key.php`)
      .toPromise();

    if (!vapidRes?.publicKey) {
      throw new Error('Could not fetch push key from server.');
    }

    const keyBytes = urlBase64ToUint8Array(vapidRes.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !this.keysMatch(sub.options?.applicationServerKey, keyBytes)) {
      await sub.unsubscribe().catch(() => false);
      sub = null;
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes as unknown as BufferSource,
      });
    }

    return sub;
  }

  private async syncExistingSubscriptionForUser(userId: string): Promise<void> {
    if (!this.pushSupported() || !this.appConfig.notificationSettings().enableWebPush) {
      this.isSubscribed.set(false);
      return;
    }

    this.refreshPermissionState();
    if (this.permissionState() !== 'granted') {
      this.isSubscribed.set(false);
      return;
    }

    try {
      const reg = await this.getPushRegistration();
      const existingSub = await reg?.pushManager.getSubscription();
      if (reg && existingSub) {
        const sub = await this.ensureSyncedPushSubscription(reg);
        if (sub) {
          await this.saveSubscriptionToServer(userId, sub);
          this.isSubscribed.set(true);
          return;
        }
      }
      this.isSubscribed.set(false);
    } catch {
      this.isSubscribed.set(false);
    }
  }

  async enablePushNotifications(): Promise<boolean> {
    const user = this.auth.currentUser();
    if (!user) return false;

    if (!this.isSecureContext()) {
      this.toast.show(
        'Background OS push requires HTTPS or localhost. Live in-app alerts remain active on HTTP intranet.',
        'info',
        5000
      );
      this.dismissOptInBanner();
      return false;
    }

    if (!this.pushSupported()) {
      this.toast.show('This browser does not support Web Push notifications.', 'warning');
      return false;
    }

    this.isSubscribing.set(true);
    try {
      const perm = await Notification.requestPermission();
      this.permissionState.set(perm);

      if (perm !== 'granted') {
        this.toast.show(
          perm === 'denied'
            ? 'Notification permission blocked in browser site settings.'
            : 'Notification prompt dismissed.',
          'warning'
        );
        return false;
      }

      const reg = await this.getPushRegistration();
      if (!reg) {
        this.toast.show('Service Worker is not ready yet. Please refresh and try again.', 'error');
        return false;
      }

      const sub = await this.ensureSyncedPushSubscription(reg);
      if (!sub) {
        this.toast.show('Could not create browser push subscription.', 'error');
        return false;
      }

      await this.saveSubscriptionToServer(user.id, sub);
      this.isSubscribed.set(true);
      this.dismissOptInBanner();
      this.toast.show('Push notifications enabled for this device!', 'success');
      return true;
    } catch (err: any) {
      console.error('Failed to enable push notifications:', err);
      this.toast.show(
        err?.message || 'Could not enable background push on this network. In-app live alerts remain active.',
        'warning',
        5000
      );
      return false;
    } finally {
      this.isSubscribing.set(false);
    }
  }

  async disablePushNotifications(): Promise<void> {
    const user = this.auth.currentUser();
    if (!this.pushSupported()) return;

    try {
      const reg = await this.getPushRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        if (user) {
          await this.http
            .post(`${this.API_BASE}/subscribe.php`, {
              userId: user.id,
              action: 'unsubscribe',
              endpoint: sub.endpoint,
            })
            .toPromise();
        }
        await sub.unsubscribe();
      }
      this.isSubscribed.set(false);
      this.toast.show('Push notifications disabled for this browser.', 'info');
    } catch (err) {
      console.error('Failed to unsubscribe push:', err);
    }
  }

  async detachSubscriptionOnLogout(userId: string): Promise<void> {
    if (!this.pushSupported() || !userId) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        this.http
          .post(`${this.API_BASE}/subscribe.php`, {
            userId,
            action: 'unsubscribe',
            endpoint: sub.endpoint,
          })
          .subscribe({ error: () => {} });
      }
    } catch {
      // ignore
    }
  }

  private async saveSubscriptionToServer(userId: string, sub: PushSubscription): Promise<void> {
    const json = sub.toJSON();
    await this.http
      .post(`${this.API_BASE}/subscribe.php`, {
        userId,
        action: 'subscribe',
        endpoint: sub.endpoint,
        keys: json.keys,
        contentEncoding: 'aes128gcm',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        deviceLabel: this.detectDeviceLabel(),
      })
      .toPromise();
  }

  private detectDeviceLabel(): string {
    if (typeof navigator === 'undefined') return 'Browser';
    const ua = navigator.userAgent;
    const browser = ua.includes('Edg')
      ? 'Edge'
      : ua.includes('Chrome')
        ? 'Chrome'
        : ua.includes('Firefox')
          ? 'Firefox'
          : ua.includes('Safari')
            ? 'Safari'
            : 'Browser';
    const os = ua.includes('Windows')
      ? 'Windows'
      : ua.includes('Android')
        ? 'Android'
        : ua.includes('Mac')
          ? 'macOS'
          : ua.includes('Linux')
            ? 'Linux'
            : 'Device';
    return `${browser} on ${os}`;
  }

  fetchNotifications(): Observable<Notification[]> {
    const user = this.auth.currentUser();
    if (!user) return of([]);

    return this.http.get<Notification[]>(`${this.API_BASE}/get_notifications.php?userId=${user.id}`).pipe(
      tap((notes) => {
        const list = Array.isArray(notes) ? notes : [];
        const previousIds = new Set(this.notifications().map((n) => String(n.id)));

        for (const n of list) {
          const idKey = String(n.id);
          const isNewItem = this.hasCompletedInitialFetch ? !previousIds.has(idKey) : !previousIds.has(idKey) && list.length > 0;

          if (this.hasCompletedInitialFetch && isNewItem && !this.shownNotificationIds.has(idKey)) {
            this.shownNotificationIds.add(idKey);
            this.presentIncomingNotification(n);
          } else {
            this.shownNotificationIds.add(idKey);
          }
        }

        this.hasCompletedInitialFetch = true;
        this.notifications.set(list);
        this.unreadCount.set(list.length);
      }),
      catchError(() => of([]))
    );
  }

  private async presentIncomingNotification(n: Notification): Promise<void> {
    const title = resolveNotificationTitle(n, this.appConfig.companyName());
    this.enqueueLivePopup({
      id: n.id,
      title,
      message: n.message,
      type: n.type,
      actionUrl: n.actionUrl || null,
      relatedId: n.relatedId,
      referenceId: n.referenceId,
      parentId: n.parentId,
      createdAt: n.createdAt,
    });
    this.playNotificationSound();

    if (Capacitor.isNativePlatform()) {
      await LocalNotifications.schedule({
        notifications: [
          {
            title,
            body: n.message,
            id: typeof n.id === 'number' ? n.id : Math.floor(Math.random() * 100000),
            schedule: { at: new Date(Date.now() + 100) },
            sound: undefined,
            attachments: undefined,
            actionTypeId: '',
            extra: null,
          },
        ],
      });
      return;
    }

    // Show OS desktop popup in secure contexts when tab is backgrounded (or push didn't already show it)
    if (
      this.isSecureContext() &&
      this.permissionState() === 'granted' &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      this.showBrowserOsNotification(title, n);
    }
  }

  private async showBrowserOsNotification(title: string, n: Notification): Promise<void> {
    const options: NotificationOptions = {
      body: n.message,
      icon: 'icons/icon-192x192.png',
      tag: `notif-${n.id}`,
      data: {
        id: n.id,
        type: n.type,
        referenceId: n.referenceId || null,
        relatedId: n.relatedId || null,
        actionUrl: n.actionUrl || null,
      },
    };

    try {
      const reg = await this.getPushRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, options);
        return;
      }
      const osNotif = new Notification(title, options);
      osNotif.onclick = () => {
        window.focus();
        this.navigateToNotification(n);
        osNotif.close();
      };
    } catch {
      // Fallback safely handled by in-app popup
    }
  }

  enqueueLivePopup(popup: LiveNotificationPopup): void {
    this.livePopups.update((curr) => {
      if (curr.some((p) => String(p.id) === String(popup.id))) return curr;
      return [popup, ...curr].slice(0, 4);
    });

    setTimeout(() => {
      this.dismissLivePopup(popup.id);
    }, 6500);
  }

  dismissLivePopup(id: number | string): void {
    this.livePopups.update((curr) => curr.filter((p) => String(p.id) !== String(id)));
  }

  private playNotificationSound(): void {
    if (!this.soundEnabled() || typeof window === 'undefined') return;
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } catch {
      // AudioContext may be blocked before user interaction
    }
  }

  navigateToNotification(n: Partial<Notification>): void {
    if (n.id !== undefined && n.id !== null) {
      this.markAsRead(n.id);
      this.dismissLivePopup(n.id);
    }

    const resolved = resolveNotificationRoute(n);
    if (resolved) {
      this.router.navigate(resolved.commands, resolved.queryParams ? { queryParams: resolved.queryParams } : undefined);
      return;
    }

    if (n.actionUrl) {
      this.router.navigateByUrl(n.actionUrl);
    }
  }

  sendTestNotification(): Observable<any> {
    const user = this.auth.currentUser();
    if (!user) return of(null);

    return this.http
      .post<any>(`${this.API_BASE}/send_broadcast.php`, {
        senderUserId: user.id,
        targetMode: 'self',
        title: `${this.appConfig.appName()} Test Alert`,
        message: 'Notifications are working! Click to open dashboard.',
        actionUrl: this.appConfig.getDefaultRoute(),
        type: 'Test',
      })
      .pipe(tap(() => this.fetchNotifications().subscribe()));
  }

  sendBroadcast(payload: BroadcastRequest): Observable<any> {
    const user = this.auth.currentUser();
    return this.http.post<any>(`${this.API_BASE}/send_broadcast.php`, {
      ...payload,
      senderUserId: user?.id,
    });
  }

  getPushStats(): Observable<PushStatsResponse> {
    const user = this.auth.currentUser();
    return this.http.get<PushStatsResponse>(`${this.API_BASE}/subscription_stats.php?userId=${user?.id || ''}`);
  }

  requestUnlockNotification(fileId: string) {
    const user = this.auth.currentUser();
    if (!user) return;
    return this.http.post<any>(`${this.API_BASE}/request_unlock.php`, { fileId, userId: user.id });
  }

  markAsRead(notificationId: number | string) {
    const user = this.auth.currentUser();
    if (!user) return;

    this.http.post<any>(`${this.API_BASE}/mark_read.php`, { notificationId, userId: user.id }).subscribe(() => {
      this.notifications.update((notes) => notes.filter((n) => String(n.id) !== String(notificationId)));
      this.unreadCount.update((c) => Math.max(0, c - 1));
    });
  }

  markAllAsRead() {
    const user = this.auth.currentUser();
    if (!user) return;

    this.http.post<any>(`${this.API_BASE}/mark_read.php`, { markAll: true, userId: user.id }).subscribe(() => {
      this.notifications.set([]);
      this.unreadCount.set(0);
      this.livePopups.set([]);
    });
  }
}
