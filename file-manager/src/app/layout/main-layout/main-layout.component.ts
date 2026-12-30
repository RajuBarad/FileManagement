import { Component, inject, ViewChild, OnInit, effect } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { SidebarComponent } from '../../components/sidebar/sidebar.component';
import { HeaderComponent } from '../../components/header/header.component';
import { ToastContainerComponent } from '../../core/services/toast.service';
import { LayoutService } from '../../core/services/layout.service';
import { CommonModule } from '@angular/common';
import { TaskModalComponent } from '../../features/tasks/task-modal.component';
import { TaskService } from '../../core/services/task.service';
import { PermissionService } from '../../core/services/permission.service';
import { AuthService } from '../../core/services/auth.service';
import { NotificationPromptComponent } from '../../components/notification-prompt/notification-prompt.component';
import { OverdueTasksModalComponent } from '../../components/overdue-tasks-modal/overdue-tasks-modal.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [CommonModule, RouterOutlet, SidebarComponent, HeaderComponent, ToastContainerComponent, TaskModalComponent, NotificationPromptComponent, OverdueTasksModalComponent],
  template: `
    <div class="flex h-full w-full overflow-hidden bg-gray-50 dark:bg-gray-900 transition-colors duration-300">
      
      <!-- Mobile Backdrop -->
      <div *ngIf="layoutService.isMobileSidebarOpen()" 
           (click)="layoutService.closeSidebar()"
           class="fixed inset-0 bg-black/50 z-40 md:hidden animate-in fade-in duration-200">
      </div>

      <!-- Sidebar -->
      <app-sidebar class="block h-full flex-shrink-0 border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 
                          fixed md:static inset-y-0 left-0 z-50 w-64 transform transition-all duration-300 ease-in-out"
                          [class.-translate-x-full]="!layoutService.isMobileSidebarOpen()"
                          [class.translate-x-0]="layoutService.isMobileSidebarOpen()"
                          [class.md:translate-x-0]="!layoutService.isDesktopSidebarCollapsed()"
                          [class.md:w-64]="!layoutService.isDesktopSidebarCollapsed()"
                          [class.md:w-0]="layoutService.isDesktopSidebarCollapsed()"
                          [class.md:overflow-hidden]="layoutService.isDesktopSidebarCollapsed()"
                          [class.md:border-r-0]="layoutService.isDesktopSidebarCollapsed()">
      </app-sidebar>

      <div class="flex-1 flex flex-col min-w-0 h-full">
        <app-header class="block h-16 flex-shrink-0 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 relative z-20"></app-header>
        <main class="flex-1 overflow-auto p-4 md:p-6 relative bg-gray-50 dark:bg-gray-900">
          <router-outlet></router-outlet>
          <app-toast-container></app-toast-container>
        </main>
      </div>

      <!-- Global Task Modal (Outside Main Stacking Context) -->
      <app-task-modal #globalTaskModal (onSave)="handleGlobalTaskSaved()"></app-task-modal>

      <!-- Global Overdue > 7 Days Created Tasks Modal -->
      <app-overdue-tasks-modal></app-overdue-tasks-modal>

      <!-- Global OneSignal-style Opt-in Prompt & Floating Live Alerts -->
      <app-notification-prompt></app-notification-prompt>
    </div>
  `
})
export class MainLayoutComponent implements OnInit {
  layoutService = inject(LayoutService);
  taskService = inject(TaskService);
  permissionService = inject(PermissionService);
  private authService = inject(AuthService);
  private router = inject(Router);
  private autoAlertTriggeredForUserId: string | null = null;

  @ViewChild('globalTaskModal') taskModal!: TaskModalComponent;

  constructor() {
    effect(() => {
      const user = this.authService.currentUser();
      const permissionsLoaded = this.permissionService.isLoaded();
      if (!user) {
        this.autoAlertTriggeredForUserId = null;
        this.taskService.resetOverdueAlertSession();
        return;
      }

      if (this.autoAlertTriggeredForUserId !== String(user.id) && (permissionsLoaded || user.role === 'admin')) {
        this.autoAlertTriggeredForUserId = String(user.id);
        if (this.permissionService.canView('tasks')) {
          this.taskService.loadCreatorOverdueAlerts(true);
        }
      }
    }, { allowSignalWrites: true });
  }

  ngOnInit() {
    this.permissionService.loadMyPermissions().subscribe();

    this.taskService.modalRequest$.subscribe(req => {
      this.taskModal.open(req.mode, req.task, req.initialStatus);
    });
  }

  handleGlobalTaskSaved() {
    this.taskService.triggerRefresh();
    if (!this.router.url.startsWith('/tasks') && this.permissionService.canView('tasks')) {
      this.taskService.loadCreatorOverdueAlerts(false);
    }
  }
}

