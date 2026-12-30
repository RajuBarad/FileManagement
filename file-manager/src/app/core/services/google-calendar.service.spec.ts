import '@angular/compiler';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GoogleCalendarService } from './google-calendar.service';
import { AppConfigService } from './app-config.service';

describe('GoogleCalendarService', () => {
    let service: GoogleCalendarService;
    let httpMock: HttpTestingController;
    let appConfig: AppConfigService;

    beforeAll(() => {
        const tb = getTestBed();
        if (!tb.platform) {
            tb.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
        }
    });

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                GoogleCalendarService,
                AppConfigService
            ]
        });

        service = TestBed.inject(GoogleCalendarService);
        httpMock = TestBed.inject(HttpTestingController);
        appConfig = TestBed.inject(AppConfigService);
    });

    afterEach(() => {
        httpMock.verify();
        TestBed.resetTestingModule();
    });

    it('loads Google Calendar status and updates signal', () => {
        service.loadStatus().subscribe((status) => {
            expect(status).not.toBeNull();
            expect(status?.enabled).toBe(false);
            expect(status?.connected).toBe(true);
            expect(status?.googleEmail).toBe('user@example.com');
            expect(status?.calendarMode).toBe('dedicated');
            expect(service.status()?.syncedTaskCount).toBe(4);
        });

        const req = httpMock.expectOne(`${appConfig.apiUrl()}/google-calendar/status.php`);
        expect(req.request.method).toBe('GET');
        req.flush({
            status: 'success',
            enabled: false,
            configured: true,
            connected: true,
            googleEmail: 'user@example.com',
            calendarId: 'cal-123',
            calendarName: 'BVA Tasks',
            calendarMode: 'dedicated',
            syncScope: 'assigned',
            syncEnabled: true,
            lastSyncedAt: '2026-12-15 11:00:00',
            lastError: null,
            syncedTaskCount: 4
        });
    });

    it('detects pulled changes correctly', () => {
        expect(service.hasPulledChanges(null)).toBe(false);
        expect(service.hasPulledChanges({
            status: 'success',
            pulled: { created: 0, updated: 0, unscheduled: 0 },
            pushed: 2,
            lastSyncedAt: ''
        })).toBe(false);

        expect(service.hasPulledChanges({
            status: 'success',
            pulled: { created: 0, updated: 1, unscheduled: 0 },
            pushed: 0,
            lastSyncedAt: ''
        })).toBe(true);
    });

    it('throttles consecutive silent syncs', () => {
        service.syncNow(true).subscribe();
        const req = httpMock.expectOne(`${appConfig.apiUrl()}/google-calendar/sync.php`);
        req.flush({
            status: 'success',
            pulled: { created: 0, updated: 0, unscheduled: 0 },
            pushed: 0,
            lastSyncedAt: '2026-12-15 11:05:00'
        });
        const statusReq = httpMock.expectOne(`${appConfig.apiUrl()}/google-calendar/status.php`);
        statusReq.flush({ configured: true, connected: true });

        // Immediate second silent call should be skipped without issuing HTTP
        let secondResult: any = 'not-called';
        service.syncNow(true).subscribe((res) => {
            secondResult = res;
        });
        expect(secondResult).toBeNull();
    });
});
