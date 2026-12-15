import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { IconsModule } from '../../core/modules/icons.module';
import { TaskService } from '../../core/services/task.service';
import { AuthService } from '../../core/services/auth.service';
import { PermissionService } from '../../core/services/permission.service';
import { Task } from '../../core/models/task.model';
import { getDaysPastDue, getTaskAssigneeSummary } from '../../core/utils/task-filters.util';

@Component({
  selector: 'app-overdue-tasks-modal',
  standalone: true,
  imports: [CommonModule, IconsModule],
  template: `
    @if (taskService.overdueAlertModalOpen() && allFlaggedTasks().length > 0) {
      <div
        class="fixed inset-0 bg-black/60 backdrop-blur-[1px] flex items-center justify-center z-[55] p-4 animate-in fade-in duration-200"
        (click)="close()"
      >
        <div
          class="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-rose-200 dark:border-rose-900/60 w-full max-w-3xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200"
          (click)="$event.stopPropagation()"
        >
          <!-- Modal Header -->
          <div class="px-6 py-4 bg-gradient-to-r from-rose-600 to-amber-600 text-white flex items-start justify-between gap-4">
            <div class="flex items-start gap-3">
              <div class="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
                <lucide-icon name="alert-triangle" class="h-5 w-5 text-white"></lucide-icon>
              </div>
              <div>
                <h3 class="text-lg font-bold leading-snug">
                  Tasks Overdue More Than {{ taskService.overdueAlertThresholdDays() }} {{ taskService.overdueAlertThresholdDays() === 1 ? 'Day' : 'Days' }} ({{ allFlaggedTasks().length }})
                </h3>
                <p class="text-xs text-rose-100 mt-0.5">
                  Created by you or assigned to you and still pending past {{ taskService.overdueAlertThresholdDays() }} {{ taskService.overdueAlertThresholdDays() === 1 ? 'day' : 'days' }} of their due date.
                </p>
              </div>
            </div>
            <button
              (click)="close()"
              class="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition"
              title="Dismiss"
            >
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <!-- Audience Filter Tabs -->
          <div class="px-6 py-2.5 bg-rose-50/70 dark:bg-gray-900/60 border-b border-rose-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button
                (click)="audienceFilter.set('all')"
                class="px-3 py-1 rounded-full font-semibold transition"
                [ngClass]="
                  audienceFilter() === 'all'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50'
                "
              >
                All ({{ allFlaggedTasks().length }})
              </button>
              <button
                (click)="audienceFilter.set('created')"
                class="px-3 py-1 rounded-full font-semibold transition"
                [ngClass]="
                  audienceFilter() === 'created'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50'
                "
              >
                Created by You ({{ createdByMeCount() }})
              </button>
              <button
                (click)="audienceFilter.set('assigned')"
                class="px-3 py-1 rounded-full font-semibold transition"
                [ngClass]="
                  audienceFilter() === 'assigned'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50'
                "
              >
                Assigned to You ({{ assignedToMeCount() }})
              </button>
            </div>
            <span class="text-[11px] font-medium text-rose-700 dark:text-rose-300">
              Sorted oldest due date first
            </span>
          </div>

          <!-- Tasks List -->
          <div class="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700/80 p-2">
            @for (task of filteredTasks(); track task.id) {
              @let summary = getAssigneeInfo(task);
              @let overdueDays = getOverdueDays(task.dueDate);
              <div class="p-4 rounded-xl hover:bg-rose-50/40 dark:hover:bg-gray-700/40 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="text-xs font-semibold px-2 py-0.5 rounded"
                      [ngClass]="getPriorityClass(task.priority)"
                    >
                      {{ task.priority }}
                    </span>
                    <span class="text-xs font-semibold px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                      {{ task.status }}
                    </span>
                    @if (overdueDays !== null) {
                      <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center gap-1">
                        <lucide-icon name="clock" class="h-3 w-3"></lucide-icon>
                        {{ overdueDays }} days overdue
                      </span>
                    }
                    @if (task.dueDate) {
                      <span class="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                        <lucide-icon name="calendar" class="h-3 w-3"></lucide-icon>
                        Due: {{ task.dueDate | date:'dd/MM/yyyy' }}
                      </span>
                    }
                  </div>

                  <h4
                    (click)="viewComments(task)"
                    class="text-sm font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer truncate"
                    title="{{ task.title }}"
                  >
                    {{ task.title }}
                  </h4>

                  <!-- Created By & Assigned User Names (excluding creator from Assigned list) -->
                  <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span class="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/80 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                      By: {{ isCreatedByMe(task) ? 'You (' + (task.createdByName || 'Creator') + ')' : (task.createdByName || 'Unknown') }}
                    </span>
                    @if (summary.nonCreatorItems.length > 0) {
                      <span class="text-[11px] font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1 ml-1">
                        <lucide-icon name="users" class="h-3 w-3"></lucide-icon>
                        Assigned:
                      </span>
                      @for (person of summary.nonCreatorItems; track person.id) {
                        <span
                          class="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border"
                          [ngClass]="
                            person.isSelf
                              ? 'bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700'
                              : 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                          "
                        >
                          <lucide-icon name="user" class="h-3 w-3"></lucide-icon>
                          {{ person.name }}
                        </span>
                      }
                    }
                  </div>
                </div>

                <!-- Quick Actions -->
                <div class="flex items-center gap-2 shrink-0">
                  <button
                    *ngIf="permissionService.canComment('tasks')"
                    (click)="viewComments(task)"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition flex items-center gap-1"
                    title="Open Comments & Sub-Tasks"
                  >
                    <lucide-icon name="message-square" class="h-3.5 w-3.5"></lucide-icon>
                    Details
                  </button>
                  <button
                    *ngIf="permissionService.canUpdate('tasks')"
                    (click)="editTask(task)"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 transition flex items-center gap-1"
                    title="Edit Task / Update Due Date or Status"
                  >
                    <lucide-icon name="edit-3" class="h-3.5 w-3.5"></lucide-icon>
                    Edit
                  </button>
                </div>
              </div>
            }

            @if (filteredTasks().length === 0) {
              <div class="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No tasks match this filter tab.
              </div>
            }
          </div>

          <!-- Footer -->
          <div class="px-6 py-3.5 bg-gray-50 dark:bg-gray-900/60 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
            <span class="text-xs text-gray-500 dark:text-gray-400">
              Highlighted on your Tasks board so you can follow up quickly.
            </span>
            <div class="flex items-center gap-2">
              <button
                (click)="goToTasksBoard()"
                class="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition flex items-center gap-1.5 shadow-sm"
              >
                <lucide-icon name="check-square" class="h-3.5 w-3.5"></lucide-icon>
                Go to Tasks Board
              </button>
              <button
                (click)="close()"
                class="px-4 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class OverdueTasksModalComponent {
  taskService = inject(TaskService);
  private authService = inject(AuthService);
  permissionService = inject(PermissionService);
  private router = inject(Router);

  audienceFilter = signal<'all' | 'created' | 'assigned'>('all');

  allFlaggedTasks = computed(() => this.taskService.creatorOverdue7DaysTasks());

  createdByMeCount = computed(() => {
    const me = this.authService.currentUser()?.id;
    return this.allFlaggedTasks().filter((t) => !!me && String(t.createdByUserId) === String(me)).length;
  });

  assignedToMeCount = computed(() => {
    const me = this.authService.currentUser()?.id;
    return this.allFlaggedTasks().filter((t) => getTaskAssigneeSummary(t, me).includesSameUser).length;
  });

  filteredTasks = computed(() => {
    const mode = this.audienceFilter();
    const list = this.allFlaggedTasks();
    if (mode === 'all') return list;
    const me = this.authService.currentUser()?.id;
    if (mode === 'created') {
      return list.filter((t) => !!me && String(t.createdByUserId) === String(me));
    }
    return list.filter((t) => getTaskAssigneeSummary(t, me).includesSameUser);
  });

  isCreatedByMe(task: Task): boolean {
    const me = this.authService.currentUser()?.id;
    return !!me && String(task.createdByUserId) === String(me);
  }

  getAssigneeInfo(task: Task) {
    return getTaskAssigneeSummary(task, this.authService.currentUser()?.id);
  }

  getOverdueDays(dueDate?: Date): number | null {
    return getDaysPastDue(dueDate);
  }

  getPriorityClass(priority: string): string {
    switch (priority) {
      case 'High':
        return 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300';
      case 'Medium':
        return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300';
      case 'Low':
        return 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300';
      default:
        return 'bg-gray-100 text-gray-700';
    }
  }

  editTask(task: Task) {
    this.taskService.openModal('edit', task);
  }

  viewComments(task: Task) {
    this.taskService.openModal('comments', task);
  }

  goToTasksBoard() {
    this.close();
    this.router.navigate(['/tasks'], { queryParams: { dueFilter: 'OverdueThreshold' } });
  }

  close() {
    this.taskService.closeOverdueAlertModal();
  }
}
