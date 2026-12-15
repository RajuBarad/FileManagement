import { Component, inject, OnInit, signal, ElementRef, ViewChild, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconsModule } from '../../core/modules/icons.module';
import { AuthService } from '../../core/services/auth.service';
import { FileSystemService } from '../../core/services/file-system.service';
import { FileSystemItem } from '../../core/models/file-system.model';
import { FormsModule, ReactiveFormsModule, FormControl } from '@angular/forms';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { RouterModule, Router } from '@angular/router';
import { NotificationService, resolveNotificationTitle } from '../../core/services/notification.service';
import { FilePreviewService } from '../../core/services/file-preview.service';
import { ToastService } from '../../core/services/toast.service';

import { LayoutService } from '../../core/services/layout.service';
import { PermissionService } from '../../core/services/permission.service';
import { AppConfigService } from '../../core/services/app-config.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, IconsModule, RouterModule, ReactiveFormsModule, FormsModule],
  template: `
    <header class="flex items-center justify-between px-2 md:px-6 h-full gap-2 md:gap-3">
        <!-- Mobile Menu Toggler -->
        <button (click)="layoutService.toggleSidebar()" class="md:hidden p-2 text-gray-500 hover:bg-gray-100 rounded-lg flex-shrink-0">
            <lucide-icon name="menu" class="h-6 w-6"></lucide-icon>
        </button>

      <div class="flex-1 max-w-2xl min-w-0">
        <div class="relative z-50">
          <lucide-icon name="search" class="absolute left-2 md:left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400 pointer-events-none"></lucide-icon>
          <input type="text" placeholder="Search in Drive" 
                 [formControl]="searchControl"
                 (focus)="onInputFocus()"
                 (blur)="onInputBlur()"
                 (keyup.enter)="onSearchEnter()"
                 class="w-full bg-gray-100 dark:bg-gray-800 border-none rounded-lg pl-9 md:pl-12 pr-2 md:pr-4 py-2.5 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900 focus:bg-white dark:focus:bg-gray-800 transition outline-none text-gray-700 dark:text-gray-200 placeholder-gray-400 shadow-sm text-sm truncate">
          
          <!-- Search Dropdown (Google Drive Style) -->
          <div *ngIf="showDropdown() && searchControl.value?.trim()" 
               class="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 max-h-96 overflow-y-auto py-2 animate-in fade-in zoom-in-95 duration-100 w-[calc(100vw-20px)] md:w-full z-[100]">
             
              <div *ngIf="isSearching()" class="px-4 py-3 flex items-center justify-center text-gray-500 dark:text-gray-400 gap-2">
                 <lucide-icon name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
                 <span class="text-sm">Searching...</span>
              </div>

               <div *ngIf="!isSearching()">
                   <!-- No Results -->
                   <div *ngIf="searchResults().length === 0" class="px-4 py-3 text-center text-gray-500 dark:text-gray-400 text-sm">
                       No results found matching "{{ searchControl.value }}"
                   </div>

                   <!-- Results List -->
                   <div *ngIf="searchResults().length > 0">
                       <!-- Result Count (Debug/Info) -->
                       <div class="px-4 pb-2 border-b border-gray-100 dark:border-gray-700 mb-2 text-xs text-gray-500 dark:text-gray-400">
                           Found {{ searchResults().length }} results
                       </div>

                       @for (item of searchResults(); track item.id) {
                           <div (mousedown)="onResultClick(item)" class="flex items-center px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer group border-b border-gray-700/10 dark:border-gray-700/50">
                               <!-- Icon -->
                               <div class="h-8 w-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center shrink-0 mr-3">
                                   @if (item.type === 'folder') {
                                       <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-gray-500 dark:text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>
                                   } @else {
                                       <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-gray-500 dark:text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
                                   }
                               </div>
                                
                               <!-- Text (Using flex-col structure that worked in debug) -->
                               <div class="flex-1 min-w-0 flex flex-col">
                                   <span class="text-sm font-medium text-gray-900 dark:text-gray-100 truncate" [title]="item.name">{{ item.name }}</span>
                                   <span class="text-xs text-gray-500 dark:text-gray-400 truncate">{{ item.ownerName || 'Me' }}</span>
                               </div>

                                 <!-- Action (Using SVG just in case Lucide arrow is also bad, though arrow was likely fine) -->
                               <div class="ml-2 opacity-0 group-hover:opacity-100 transition">
                                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                               </div>
                           </div>
                       }
               </div>
          </div>
        </div>
      </div>
    </div>
      
      <div class="flex items-center gap-2 md:gap-4 ml-2 md:ml-4 flex-shrink-0">
        <div class="relative group">
          <button class="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition relative shrink-0">
             <lucide-icon name="bell" class="h-5 w-5"></lucide-icon>
             <span *ngIf="notificationService.unreadCount() > 0"
                   class="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border border-white dark:border-gray-900">
               {{ notificationService.unreadCount() > 9 ? '9+' : notificationService.unreadCount() }}
             </span>
          </button>
          
          <!-- Notification Dropdown -->
          <div class="absolute right-0 top-full pt-2 w-80 sm:w-96 hidden group-hover:block transition z-50">
             <div class="bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden">
                <div class="px-4 py-2.5 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 flex justify-between items-center">
                   <div class="flex items-center gap-2">
                     <span class="text-sm font-semibold text-gray-700 dark:text-gray-200">Notifications</span>
                     <span class="text-[11px] px-1.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-semibold">
                       {{ notificationService.unreadCount() }} New
                     </span>
                   </div>
                   <div class="flex items-center gap-1.5">
                     <button type="button" (click)="notificationService.toggleSound()"
                             [title]="notificationService.soundEnabled() ? 'Mute alert sound' : 'Unmute alert sound'"
                             class="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded hover:bg-gray-200/60 dark:hover:bg-gray-700 transition">
                       <lucide-icon [name]="notificationService.soundEnabled() ? 'volume-2' : 'volume-x'" class="h-3.5 w-3.5"></lucide-icon>
                     </button>
                     <button *ngIf="notificationService.unreadCount() > 0"
                             type="button"
                             (click)="notificationService.markAllAsRead()"
                             title="Mark all as read"
                             class="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 px-1">
                       <lucide-icon name="check-check" class="h-3.5 w-3.5"></lucide-icon>
                       Clear
                     </button>
                   </div>
                </div>

                <!-- OneSignal-style Push Status & Controls Bar -->
                <div class="px-4 py-2 bg-gray-50/50 dark:bg-gray-900/40 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2 text-[11px]">
                   <div class="flex items-center gap-1.5 min-w-0">
                     <span class="h-2 w-2 rounded-full shrink-0"
                           [ngClass]="notificationService.isSubscribed() ? 'bg-emerald-500' : (notificationService.isSecureContext() ? 'bg-amber-500' : 'bg-blue-500')"></span>
                     <span class="text-gray-600 dark:text-gray-300 truncate font-medium">{{ notificationService.pushStatusLabel() }}</span>
                   </div>
                   <div class="flex items-center gap-1.5 shrink-0">
                     <button *ngIf="notificationService.pushSupported() && !notificationService.isSubscribed() && notificationService.permissionState() !== 'denied'"
                             type="button"
                             [disabled]="notificationService.isSubscribing()"
                             (click)="notificationService.enablePushNotifications()"
                             class="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold transition">
                       Enable
                     </button>
                     <button *ngIf="notificationService.isSubscribed()"
                             type="button"
                             (click)="notificationService.disablePushNotifications()"
                             class="px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 font-medium transition">
                       Mute Push
                     </button>
                     <button type="button"
                             (click)="sendSelfTestNotification()"
                             class="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 font-semibold transition">
                       Test
                     </button>
                   </div>
                </div>
                <div *ngIf="!notificationService.isSecureContext()" class="px-4 py-1.5 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/40 text-[10px] text-blue-700 dark:text-blue-300">
                   HTTP intranet mode: live alerts appear while open. Enable HTTPS for closed-tab OS push.
                </div>

                <div class="max-h-80 overflow-y-auto">
                   @if (notificationService.notifications().length === 0) {
                       <div class="p-4 text-center text-sm text-gray-500">No new notifications</div>
                   } @else {
                        @for (n of notificationService.notifications(); track n.id) {
                            <div (click)="handleNotificationClick(n)" 
                                 [class.border-l-4]="n.type === 'TaskReminderToday' || n.type === 'Broadcast' || n.type === 'Announcement'"
                                 [class.border-l-red-500]="n.type === 'TaskReminderToday'"
                                 [class.border-l-indigo-500]="n.type === 'Broadcast' || n.type === 'Announcement'"
                                 class="px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer border-b border-gray-50 dark:border-gray-700 last:border-0 flex gap-2">
                                
                                <div *ngIf="n.type === 'TaskReminderToday'" class="flex items-center text-red-500 shrink-0">
                                    <lucide-icon name="alert-triangle" class="h-4 w-4"></lucide-icon>
                                </div>
                                <div *ngIf="n.type === 'TaskReminderTomorrow'" class="flex items-center text-yellow-500 shrink-0">
                                    <lucide-icon name="alert-circle" class="h-4 w-4"></lucide-icon>
                                </div>
                                <div *ngIf="n.type === 'Broadcast' || n.type === 'Announcement'" class="flex items-center text-indigo-500 shrink-0">
                                    <lucide-icon name="megaphone" class="h-4 w-4"></lucide-icon>
                                </div>

                                <div class="flex-1">
                                    <p class="text-sm font-semibold text-gray-800 dark:text-gray-200"
                                       [class.text-red-600]="n.type === 'TaskReminderToday'"
                                       [class.dark:text-red-400]="n.type === 'TaskReminderToday'"
                                       [class.text-yellow-600]="n.type === 'TaskReminderTomorrow'"
                                       [class.dark:text-yellow-400]="n.type === 'TaskReminderTomorrow'">
                                        {{ getNotificationTitle(n) }}
                                    </p>
                                    <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">{{ n.message }}</p>
                                    <p class="text-[10px] text-gray-400 mt-1">{{ n.createdAt | date:'dd/MM/yyyy, h:mm a' }}</p>
                                </div>
                            </div>
                        }
                   }
                </div>
             </div>
          </div>
        </div>
        <button *ngIf="authService.isAdmin() && appConfig.isMenuEnabled('admin')" routerLink="/admin" class="p-2 text-gray-500 hover:bg-gray-100 rounded-full transition relative tooltip-container shrink-0">
          <lucide-icon name="settings" class="h-5 w-5"></lucide-icon>
        </button>
        
        <div class="relative group">
          <button class="flex items-center gap-2 focus:outline-none shrink-0">
            <div class="h-8 w-8 bg-purple-600 rounded-full flex items-center justify-center text-white font-medium shadow-sm">
              {{ getUserInitials() }}
            </div>
            <span class="hidden md:block text-sm font-medium text-gray-700 dark:text-gray-200">{{ authService.currentUser()?.name }}</span>
            <lucide-icon name="chevron-down" class="h-4 w-4 text-gray-500 hidden md:block"></lucide-icon>
          </button>
          
          <!-- Dropdown -->
          <div class="absolute right-0 top-full pt-2 w-52 hidden group-hover:block transition z-50">
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-lg py-1 border border-gray-100 dark:border-gray-700">
                <div class="px-4 py-2 border-b border-gray-50 dark:border-gray-700">
                   <p class="text-sm font-medium text-gray-900 dark:text-gray-200">{{ authService.currentUser()?.name }}</p>
                   <p class="text-xs text-gray-500 dark:text-gray-400 truncate">{{ authService.currentUser()?.email }}</p>
                </div>
                
                <a *ngIf="appConfig.isMenuEnabled('admin') && (authService.isAdmin() || permissionService.canView('users'))" routerLink="/admin" class="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2">
                   <lucide-icon name="shield" class="h-4 w-4 text-purple-600"></lucide-icon>
                   {{ appConfig.getMenuLabel('admin', 'Admin Dashboard') }}
                </a>

                <a *ngIf="appConfig.isMenuEnabled('history') && permissionService.canView('history')" routerLink="/user-history" class="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2">
                    <lucide-icon name="history" class="h-4 w-4 text-indigo-600"></lucide-icon>
                    {{ appConfig.getMenuLabel('history', 'User History') }}
                </a>

                <button (click)="openChangePasswordModal()" class="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2">
                   <lucide-icon name="key" class="h-4 w-4 text-blue-600"></lucide-icon>
                   Change Password
                </button>
    
                <div class="border-t border-gray-100 dark:border-gray-700 my-1"></div>

                <button (click)="logout()" class="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10 flex items-center gap-2">
                   <lucide-icon name="log-out" class="h-4 w-4"></lucide-icon>
                   Sign out
                </button>
            </div>
          </div>
        </div>

      </div>

      <!-- Change Password Modal -->
      <div *ngIf="showPasswordModal()" class="fixed inset-0 z-[200] flex items-center justify-center p-4">
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/50 backdrop-blur-sm" (click)="closeChangePasswordModal()"></div>
        
        <!-- Modal Dialog -->
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50/50 dark:bg-gray-700/50">
                <div class="flex items-center gap-2">
                    <div class="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg text-blue-600 dark:text-blue-400">
                        <lucide-icon name="key" class="h-5 w-5"></lucide-icon>
                    </div>
                    <div>
                        <h3 class="text-base font-semibold text-gray-800 dark:text-white">Change Password</h3>
                        <p class="text-xs text-gray-500 dark:text-gray-400">Update your password across all sessions</p>
                    </div>
                </div>
                <button (click)="closeChangePasswordModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition">
                    <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
                </button>
            </div>
            
            <div class="p-6">
                <form (ngSubmit)="submitChangePassword()" class="space-y-4">
                    <div *ngIf="passwordError()" class="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
                        <lucide-icon name="alert-triangle" class="h-4 w-4 shrink-0"></lucide-icon>
                        <span>{{ passwordError() }}</span>
                    </div>

                    <!-- Current Password -->
                    <div>
                        <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">Current Password</label>
                        <div class="relative">
                            <input [type]="showCurrentPassword() ? 'text' : 'password'" 
                                   [(ngModel)]="passwordForm.currentPassword" 
                                   name="currentPassword" 
                                   required 
                                   placeholder="Enter current password"
                                   class="w-full px-3 py-2.5 pr-10 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
                            <button type="button" (click)="showCurrentPassword.set(!showCurrentPassword())" class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                                <lucide-icon [name]="showCurrentPassword() ? 'eye-off' : 'eye'" class="h-4 w-4"></lucide-icon>
                            </button>
                        </div>
                    </div>

                    <!-- New Password -->
                    <div>
                        <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">New Password</label>
                        <div class="relative">
                            <input [type]="showNewPassword() ? 'text' : 'password'" 
                                   [(ngModel)]="passwordForm.newPassword" 
                                   name="newPassword" 
                                   required 
                                   placeholder="Enter new password (min. 4 chars)"
                                   class="w-full px-3 py-2.5 pr-10 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
                            <button type="button" (click)="showNewPassword.set(!showNewPassword())" class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                                <lucide-icon [name]="showNewPassword() ? 'eye-off' : 'eye'" class="h-4 w-4"></lucide-icon>
                            </button>
                        </div>
                    </div>

                    <!-- Confirm New Password -->
                    <div>
                        <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">Confirm New Password</label>
                        <div class="relative">
                            <input [type]="showConfirmPassword() ? 'text' : 'password'" 
                                   [(ngModel)]="passwordForm.confirmPassword" 
                                   name="confirmPassword" 
                                   required 
                                   placeholder="Re-enter new password"
                                   class="w-full px-3 py-2.5 pr-10 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
                            <button type="button" (click)="showConfirmPassword.set(!showConfirmPassword())" class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                                <lucide-icon [name]="showConfirmPassword() ? 'eye-off' : 'eye'" class="h-4 w-4"></lucide-icon>
                            </button>
                        </div>
                    </div>

                    <div class="p-3 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg text-xs text-blue-700 dark:text-blue-300">
                        <p class="font-medium">Note:</p>
                        <p class="mt-0.5">Changing your password will immediately log you out from all devices and browser tabs for security.</p>
                    </div>

                    <div class="flex justify-end gap-3 pt-3">
                        <button type="button" (click)="closeChangePasswordModal()" class="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition font-medium">
                            Cancel
                        </button>
                        <button type="submit" [disabled]="passwordLoading()" class="bg-blue-600 text-white px-5 py-2 text-sm rounded-lg hover:bg-blue-700 transition shadow-sm font-medium disabled:opacity-50 flex items-center gap-2">
                             <lucide-icon *ngIf="passwordLoading()" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
                             Update Password
                        </button>
                    </div>
                </form>
            </div>
        </div>
      </div>
    </header>
  `
})
export class HeaderComponent implements OnInit {
  authService = inject(AuthService);
  permissionService = inject(PermissionService);
  appConfig = inject(AppConfigService);
  fileService = inject(FileSystemService);
  notificationService = inject(NotificationService);
  previewService = inject(FilePreviewService);
  layoutService = inject(LayoutService);
  toastService = inject(ToastService);
  router = inject(Router);
  searchControl = new FormControl('');

  searchResults = signal<FileSystemItem[]>([]);
  showDropdown = signal(false);
  isSearching = signal(false);

  // Change Password Modal state
  showPasswordModal = signal(false);
  passwordLoading = signal(false);
  passwordError = signal('');
  showCurrentPassword = signal(false);
  showNewPassword = signal(false);
  showConfirmPassword = signal(false);
  passwordForm = {
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  };

  openChangePasswordModal() {
    this.passwordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };
    this.passwordError.set('');
    this.passwordLoading.set(false);
    this.showCurrentPassword.set(false);
    this.showNewPassword.set(false);
    this.showConfirmPassword.set(false);
    this.showPasswordModal.set(true);
  }

  closeChangePasswordModal() {
    this.showPasswordModal.set(false);
    this.passwordForm = { currentPassword: '', newPassword: '', confirmPassword: '' };
    this.passwordError.set('');
  }

  submitChangePassword() {
    if (!this.passwordForm.currentPassword) {
      this.passwordError.set('Please enter your current password.');
      return;
    }
    if (!this.passwordForm.newPassword) {
      this.passwordError.set('Please enter a new password.');
      return;
    }
    if (this.passwordForm.newPassword.length < 4) {
      this.passwordError.set('New password must be at least 4 characters long.');
      return;
    }
    if (this.passwordForm.newPassword === this.passwordForm.currentPassword) {
      this.passwordError.set('New password cannot be the same as your current password.');
      return;
    }
    if (this.passwordForm.newPassword !== this.passwordForm.confirmPassword) {
      this.passwordError.set('Confirm password does not match new password.');
      return;
    }

    this.passwordError.set('');
    this.passwordLoading.set(true);

    this.authService.changePassword(this.passwordForm.currentPassword, this.passwordForm.newPassword).subscribe({
      next: () => {
        this.passwordLoading.set(false);
        this.closeChangePasswordModal();
        this.toastService.show('Password changed successfully! You have been logged out from all sessions.', 'success', 5000);
        this.authService.forceLogout('Password changed successfully. Please log in with your new password.');
      },
      error: (err) => {
        this.passwordLoading.set(false);
        const msg = err.error?.message || err.message || 'Failed to update password.';
        this.passwordError.set(msg);
      }
    });
  }

  ngOnInit() {
    this.searchControl.valueChanges.pipe(
      debounceTime(300),
      distinctUntilChanged()
    ).subscribe(value => {
      const term = value?.trim() ?? '';
      if (term.length > 0) {
        this.isSearching.set(true);
        this.showDropdown.set(true);
        this.fileService.quickSearch(term, 8).subscribe(results => {
          console.log('Search Results:', results); // Debug
          this.searchResults.set(results);
          this.isSearching.set(false);
        });
      } else {
        this.searchResults.set([]);
        this.showDropdown.set(false);
        this.isSearching.set(false);
        // If cleared, maybe reset global? For now, onSearchEnter handles global reset
      }
    });
  }

  onInputFocus() {
    if (this.searchControl.value?.trim()) {
      this.showDropdown.set(true);
    }
  }

  onInputBlur() {
    // Small delay to allow click event to register
    setTimeout(() => this.showDropdown.set(false), 200);
  }

  onSearchEnter() {
    const term = this.searchControl.value?.trim() ?? '';
    this.showDropdown.set(false); // Close dropdown
    if (term) {
      this.fileService.searchFiles(term, 1, 15).subscribe();
    } else {
      this.fileService.resetSearch();
      const currentFolder = this.fileService.currentFolderId();
      this.fileService.getItems(currentFolder).subscribe();
    }
  }

  onResultClick(item: FileSystemItem) {
    this.showDropdown.set(false);
    this.searchControl.setValue(item.name, { emitEvent: false }); // Optional: set text

    if (item.type === 'folder') {
      this.router.navigate(['/files', item.id]);
    } else {
      // Open preview using global service
      this.previewService.open(item);
    }
  }

  getNotificationTitle(n: any): string {
    return resolveNotificationTitle(n, 'Notification');
  }

  sendSelfTestNotification() {
    this.notificationService.sendTestNotification().subscribe({
      next: (res) => {
        if (res?.pushFailed > 0 && res?.pushError) {
          this.toastService.show(`Alert saved, but OS push failed: ${res.pushError}`, 'warning', 6000);
        } else if (res?.pushSent > 0) {
          this.toastService.show(`Test push dispatched to ${res.pushSent} device(s).`, 'success');
        }
      },
      error: () => this.toastService.show('Failed to send test notification', 'error')
    });
  }

  handleNotificationClick(n: any) {
    this.notificationService.navigateToNotification(n);
  }

  getUserInitials(): string {
    const name = this.authService.currentUser()?.name || 'User';
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
  }

  logout() {
    this.authService.logout();
  }

  trackByFileId(index: number, item: FileSystemItem): string {
    return item.id;
  }

  getIconName(item: FileSystemItem): string {
    if (!item) return 'file';
    if (item.type === 'folder') return 'folder';
    // Add more extension mapping here if needed, but for now safe default
    return 'file';
  }
}
