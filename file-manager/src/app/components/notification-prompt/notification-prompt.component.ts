import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconsModule } from '../../core/modules/icons.module';
import { NotificationService, LiveNotificationPopup } from '../../core/services/notification.service';
import { AppConfigService } from '../../core/services/app-config.service';

@Component({
  selector: 'app-notification-prompt',
  standalone: true,
  imports: [CommonModule, IconsModule],
  template: `
    <!-- OneSignal-Style Slidedown Opt-In Prompt (only shown on HTTPS/localhost when permission not granted/subscribed) -->
    <div *ngIf="notificationService.showOptInBanner()"
         class="fixed top-4 left-1/2 -translate-x-1/2 z-[150] w-[calc(100%-2rem)] max-w-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl p-4 animate-in fade-in slide-in-from-top-4 duration-300">
      <div class="flex items-start gap-3.5">
        <div class="h-11 w-11 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-800/40 overflow-hidden">
          <img *ngIf="appConfig.logoUrl() && !logoError()"
               [src]="appConfig.logoUrl()"
               [alt]="appConfig.appName()"
               (error)="logoError.set(true)"
               class="h-8 w-8 object-contain" />
          <lucide-icon *ngIf="!appConfig.logoUrl() || logoError()" name="bell-ring" class="h-5 w-5 text-blue-600 dark:text-blue-400"></lucide-icon>
        </div>
        <div class="flex-1 min-w-0">
          <h4 class="text-sm font-bold text-gray-900 dark:text-white">
            Enable {{ appConfig.appName() }} Notifications
          </h4>
          <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
            Get instant desktop alerts for assigned tasks, file shares, and team updates—even when this tab is closed.
          </p>
          <div class="flex items-center justify-end gap-2 mt-3">
            <button type="button"
                    (click)="notificationService.dismissOptInBanner()"
                    class="px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition">
              Later
            </button>
            <button type="button"
                    [disabled]="notificationService.isSubscribing()"
                    (click)="notificationService.enablePushNotifications()"
                    class="px-4 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-sm transition disabled:opacity-50 flex items-center gap-1.5">
              <lucide-icon *ngIf="notificationService.isSubscribing()" name="loader-2" class="h-3.5 w-3.5 animate-spin"></lucide-icon>
              Allow Notifications
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Real-Time OneSignal-Style Floating Notification Cards (Works on BOTH HTTPS and HTTP Intranet) -->
    <div *ngIf="notificationService.livePopups().length > 0"
         class="fixed bottom-5 right-5 z-[140] flex flex-col gap-2.5 w-[calc(100%-2.5rem)] max-w-sm pointer-events-none">
      @for (popup of notificationService.livePopups(); track popup.id) {
        <div (click)="onPopupClick(popup)"
             class="pointer-events-auto cursor-pointer bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl p-3.5 flex items-start gap-3 hover:border-blue-400 dark:hover:border-blue-600 transition animate-in fade-in slide-in-from-right-4 duration-200"
             [class.border-l-4]="popup.type === 'TaskReminderToday' || popup.type === 'Broadcast' || popup.type === 'Announcement'"
             [class.border-l-red-500]="popup.type === 'TaskReminderToday'"
             [class.border-l-indigo-600]="popup.type === 'Broadcast' || popup.type === 'Announcement'">
          <div class="h-9 w-9 rounded-lg flex items-center justify-center shrink-0"
               [ngClass]="getBadgeClasses(popup.type)">
            <lucide-icon [name]="getBadgeIcon(popup.type)" class="h-4 w-4"></lucide-icon>
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <p class="text-xs font-bold text-gray-900 dark:text-white truncate">{{ popup.title }}</p>
              <button type="button"
                      (click)="$event.stopPropagation(); notificationService.dismissLivePopup(popup.id)"
                      class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5 rounded">
                <lucide-icon name="x" class="h-3.5 w-3.5"></lucide-icon>
              </button>
            </div>
            <p class="text-xs text-gray-600 dark:text-gray-300 mt-0.5 line-clamp-2">{{ popup.message }}</p>
            <div class="flex items-center justify-between mt-1.5">
              <span class="text-[10px] text-gray-400">Just now</span>
              <span class="text-[11px] font-semibold text-blue-600 dark:text-blue-400">Open →</span>
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class NotificationPromptComponent {
  public notificationService = inject(NotificationService);
  public appConfig = inject(AppConfigService);
  logoError = signal(false);

  onPopupClick(popup: LiveNotificationPopup) {
    this.notificationService.navigateToNotification(popup);
  }

  getBadgeClasses(type: string): string {
    switch (type) {
      case 'TaskReminderToday':
        return 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400';
      case 'TaskReminderTomorrow':
        return 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400';
      case 'Broadcast':
      case 'Announcement':
        return 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-400';
      case 'TaskAssignment':
      case 'Task':
        return 'bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-400';
      default:
        return 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400';
    }
  }

  getBadgeIcon(type: string): string {
    switch (type) {
      case 'TaskReminderToday':
        return 'alert-triangle';
      case 'TaskReminderTomorrow':
        return 'alert-circle';
      case 'Broadcast':
      case 'Announcement':
        return 'megaphone';
      case 'TaskAssignment':
      case 'Task':
        return 'check-square';
      default:
        return 'bell';
    }
  }
}
