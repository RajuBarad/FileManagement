import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { TaskService } from '../../core/services/task.service';
import { ToastService } from '../../core/services/toast.service';
import { IconsModule } from '../../core/modules/icons.module';
import { RouterLink } from '@angular/router';
import { User } from '../../core/models/user.model';
import { PermissionService } from '../../core/services/permission.service';
import { ModulePermission } from '../../core/models/permission.model';
import { buildUserHierarchyTree, getUserDescendantIds } from '../../core/utils/user-hierarchy.util';
import { AppConfigService } from '../../core/services/app-config.service';
import { NotificationService, PushStatsResponse } from '../../core/services/notification.service';
import { GoogleCalendarService } from '../../core/services/google-calendar.service';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, IconsModule, RouterLink],
  template: `
    <div class="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div class="max-w-7xl mx-auto space-y-6">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div class="min-w-0">
            <h1 class="text-2xl font-bold text-gray-800 dark:text-white">Admin Dashboard</h1>
            <p class="text-sm text-gray-500 dark:text-gray-400">Manage users, hierarchy reports, and task progress</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
             <button type="button" (click)="openConfigModal()" class="flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 dark:bg-gray-700 dark:hover:bg-gray-600 text-white px-3.5 py-2 rounded-lg transition shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap">
                <lucide-icon name="settings" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>Configurations</span>
             </button>
             <button type="button" (click)="openBroadcastModal()" class="flex items-center gap-1.5 bg-purple-600 text-white px-3.5 py-2 rounded-lg hover:bg-purple-700 transition shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap">
                <lucide-icon name="megaphone" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>Push Notifications</span>
             </button>
             <a *ngIf="appConfig.isMenuEnabled('history')" routerLink="/user-history" class="flex items-center gap-1.5 bg-indigo-600 text-white px-3.5 py-2 rounded-lg hover:bg-indigo-700 transition shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap">
                <lucide-icon name="history" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>{{ appConfig.getMenuLabel('history', 'User History') }}</span>
             </a>
             <button (click)="openAddModal()" class="flex items-center gap-1.5 bg-blue-600 text-white px-3.5 py-2 rounded-lg hover:bg-blue-700 transition shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap">
                <lucide-icon name="plus" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>Add User</span>
             </button>
             <a [routerLink]="appConfig.getDefaultRoute()" class="flex items-center gap-1.5 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white font-medium bg-white dark:bg-gray-800 px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm transition hover:bg-gray-50 dark:hover:bg-gray-700 text-xs sm:text-sm whitespace-nowrap">
                <lucide-icon name="arrow-left" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>Back to {{ appConfig.isMenuEnabled('files') ? 'Files' : 'App' }}</span>
             </a>
          </div>
        </div>

        <!-- Admin Sections Tab Bar -->
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-1.5 overflow-x-auto">
          <div class="flex items-center gap-1.5 min-w-max">
            <button
              type="button"
              (click)="activeTab.set('users')"
              class="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap"
              [ngClass]="activeTab() === 'users'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'"
            >
              <lucide-icon name="users" class="h-4 w-4 shrink-0"></lucide-icon>
              <span>Registered Users</span>
              <span class="text-xs px-2 py-0.5 rounded-full font-bold shrink-0"
                    [ngClass]="activeTab() === 'users' ? 'bg-white/20 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'">
                {{ users().length }}
              </span>
            </button>

            <button
              type="button"
              (click)="activeTab.set('userStats')"
              class="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap"
              [ngClass]="activeTab() === 'userStats'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'"
            >
              <lucide-icon name="list-checks" class="h-4 w-4 shrink-0"></lucide-icon>
              <span>User Hierarchy Task Completion Stats</span>
              <span class="text-xs px-2 py-0.5 rounded-full font-bold shrink-0"
                    [ngClass]="activeTab() === 'userStats' ? 'bg-white/20 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'">
                {{ userStats().length }}
              </span>
            </button>

            <button
              type="button"
              (click)="activeTab.set('taskHierarchy')"
              class="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap"
              [ngClass]="activeTab() === 'taskHierarchy'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'"
            >
              <lucide-icon name="git-fork" class="h-4 w-4 shrink-0"></lucide-icon>
              <span>Task-Wise Hierarchy &amp; Sub-Tasks Breakdown</span>
              <span class="text-xs px-2 py-0.5 rounded-full font-bold shrink-0"
                    [ngClass]="activeTab() === 'taskHierarchy' ? 'bg-white/20 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'">
                {{ hierarchyTasks().length }}
              </span>
            </button>
          </div>
        </div>

        <!-- Registered Users List -->
        <div *ngIf="activeTab() === 'users'" class="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
            <h2 class="text-lg font-semibold text-gray-800 dark:text-white">Registered Users</h2>
          </div>
          
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 text-xs uppercase font-medium">
                <tr>
                  <th class="px-6 py-3">Name</th>
                  <th class="px-6 py-3">Email</th>
                  <th class="px-6 py-3">Role</th>
                  <th class="px-6 py-3">Parent User</th>
                  <th class="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr *ngFor="let user of users()" class="hover:bg-gray-50 dark:hover:bg-gray-700/50 border-b border-gray-100 dark:border-gray-800 last:border-0">
                  <td class="px-6 py-4 font-medium text-gray-900 dark:text-gray-200">{{ user.name }}</td>
                  <td class="px-6 py-4 text-gray-600 dark:text-gray-400">{{ user.email }}</td>
                  <td class="px-6 py-4">
                    <span [class]="user.role === 'admin' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300' : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'"
                          class="px-2 py-1 rounded-full text-xs font-medium">
                      {{ user.role }}
                    </span>
                  </td>
                  <td class="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">
                     <span *ngIf="user.parentName" class="inline-flex items-center gap-1 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded text-xs font-medium text-gray-700 dark:text-gray-300">
                        <lucide-icon name="user" class="h-3 w-3 text-blue-500"></lucide-icon>
                        {{ user.parentName }}
                     </span>
                     <span *ngIf="!user.parentName" class="text-xs text-gray-400 italic">None</span>
                  </td>
                  <td class="px-6 py-4 text-right flex justify-end gap-2">
                     <button (click)="openPermissionsModal(user)" class="p-1.5 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-lg transition" title="Module Rights & Permissions">
                        <lucide-icon name="shield" class="h-4 w-4"></lucide-icon>
                     </button>
                     <button (click)="editUser(user)" class="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition" title="Edit">
                        <lucide-icon name="edit-2" class="h-4 w-4"></lucide-icon>
                     </button>
                     <button (click)="deleteUser(user)" class="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition" title="Delete">
                        <lucide-icon name="trash-2" class="h-4 w-4"></lucide-icon>
                     </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- User Hierarchy & Task Completion Stats -->
        <div *ngIf="activeTab() === 'userStats'" class="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center bg-gray-50/50 dark:bg-gray-800/50">
            <div>
              <h2 class="text-lg font-semibold text-gray-800 dark:text-white flex items-center gap-2">
                <lucide-icon name="list-checks" class="h-5 w-5 text-purple-600 dark:text-purple-400"></lucide-icon>
                User Hierarchy Task Completion Stats
              </h2>
              <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Real-time breakdown of assigned task progress per user & sub-user</p>
            </div>
            <button (click)="loadUserStats()" class="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 flex items-center gap-1 font-medium bg-blue-50 dark:bg-blue-900/30 px-3 py-1.5 rounded-lg border border-blue-100 dark:border-blue-800 transition">
              <lucide-icon name="rotate-ccw" class="h-3.5 w-3.5"></lucide-icon>
              Refresh Stats
            </button>
          </div>
          
          <div class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 text-xs uppercase font-medium">
                <tr>
                  <th class="px-6 py-3">User Name</th>
                  <th class="px-6 py-3">Parent User / Manager</th>
                  <th class="px-6 py-3 text-center">Total Tasks</th>
                  <th class="px-6 py-3 text-center">Task Status Breakdown</th>
                  <th class="px-6 py-3">Completion Rate</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr *ngFor="let stat of userStats()" class="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition border-b border-gray-100 dark:border-gray-800 last:border-0">
                  <td class="px-6 py-4 font-medium text-gray-900 dark:text-gray-200">
                    <div class="flex items-center gap-2" [style.paddingLeft.px]="(stat.level || 0) * 24">
                      <ng-container *ngIf="(stat.level || 0) > 0">
                        <span class="text-gray-400 dark:text-gray-500 font-mono text-sm select-none leading-none">└─</span>
                      </ng-container>
                      <span>{{ stat.name }}</span>
                      <span [class]="stat.role === 'Admin' || stat.role === 'admin' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 text-[10px]' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300 text-[10px]'" class="px-2 py-0.5 rounded-full font-semibold ml-1">
                        {{ stat.role }}
                      </span>
                    </div>
                  </td>
                  <td class="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">
                     <span *ngIf="stat.parentName" class="inline-flex items-center gap-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded text-xs font-medium border border-blue-100 dark:border-blue-800">
                        <lucide-icon name="user" class="h-3 w-3 text-blue-500"></lucide-icon>
                        {{ stat.parentName }}
                     </span>
                     <span *ngIf="!stat.parentName" class="text-xs text-gray-400 italic">Top Level</span>
                  </td>
                  <td class="px-6 py-4 text-center font-bold text-gray-800 dark:text-gray-200">
                      {{ stat.totalTasks }}
                  </td>
                  <td class="px-6 py-4 text-center">
                     <div class="inline-flex items-center gap-1.5">
                        <span class="bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 px-2.5 py-0.5 rounded-full text-xs font-semibold" title="Completed">
                            {{ stat.completedTasks }} Done
                        </span>
                        <span class="bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2.5 py-0.5 rounded-full text-xs font-semibold" title="In Progress">
                            {{ stat.inProgressTasks }} Progress
                        </span>
                        <span class="bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-2.5 py-0.5 rounded-full text-xs font-semibold" title="Pending">
                            {{ stat.pendingTasks }} Pending
                        </span>
                     </div>
                  </td>
                  <td class="px-6 py-4 min-w-[180px]">
                     <div class="flex items-center gap-2">
                        <div class="flex-1 bg-gray-200 dark:bg-gray-700 h-2 rounded-full overflow-hidden">
                           <div class="bg-blue-600 h-full rounded-full transition-all duration-300" [style.width.%]="stat.completionRate"></div>
                        </div>
                        <span class="text-xs font-bold text-gray-700 dark:text-gray-300 w-10 text-right">{{ stat.completionRate }}%</span>
                     </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Task-Wise Hierarchy & Sub-Tasks Breakdown -->
        <div *ngIf="activeTab() === 'taskHierarchy'" class="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center bg-gray-50/50 dark:bg-gray-800/50">
            <div>
              <h2 class="text-lg font-semibold text-gray-800 dark:text-white flex items-center gap-2">
                <lucide-icon name="git-fork" class="h-5 w-5 text-indigo-600 dark:text-indigo-400"></lucide-icon>
                Task-Wise Hierarchy & Sub-Tasks Breakdown
              </h2>
              <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Parent task progress and assigned child user sub-task status</p>
            </div>
            <button (click)="loadHierarchyTasks()" class="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 font-medium bg-indigo-50 dark:bg-indigo-900/30 px-3 py-1.5 rounded-lg border border-indigo-100 dark:border-indigo-800 transition">
              <lucide-icon name="rotate-ccw" class="h-3.5 w-3.5"></lucide-icon>
              Refresh Tasks
            </button>
          </div>
          
          <div class="p-6 space-y-4">
            <div *ngFor="let pTask of hierarchyTasks()" class="border border-gray-200 dark:border-gray-700 rounded-xl p-4 bg-gray-50/30 dark:bg-gray-800/30 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 dark:border-gray-700/50 pb-3">
                <div>
                  <div class="flex items-center gap-2">
                    <h3 class="font-bold text-gray-900 dark:text-white text-base">{{ pTask.parentTitle }}</h3>
                    <span [class]="getStatusBadgeClass(pTask.parentStatus)" class="px-2.5 py-0.5 rounded-full text-xs font-semibold">
                      {{ pTask.parentStatus }}
                    </span>
                    <span class="text-xs text-gray-500 dark:text-gray-400">Created by <strong class="text-gray-700 dark:text-gray-300">{{ pTask.parentCreatorName }}</strong></span>
                  </div>
                </div>
                
                <div class="flex items-center gap-4">
                  <div *ngIf="pTask.totalSubTasks > 0" class="text-xs font-medium text-purple-700 dark:text-purple-300 flex items-center gap-2">
                    <span>Sub-tasks: {{ pTask.completedSubTasks }}/{{ pTask.totalSubTasks }} Done ({{ pTask.subTaskProgressRate }}%)</span>
                    <div class="w-24 bg-purple-200 dark:bg-purple-900/40 h-2 rounded-full overflow-hidden">
                      <div class="bg-purple-600 h-full rounded-full transition-all duration-300" [style.width.%]="pTask.subTaskProgressRate"></div>
                    </div>
                  </div>
                  <span *ngIf="pTask.totalSubTasks === 0" class="text-xs text-gray-400 italic">No sub-tasks</span>
                </div>
              </div>

              <!-- Nested Child Sub-tasks list -->
              <div *ngIf="pTask.subTasks && pTask.subTasks.length > 0" class="pl-4 space-y-2 border-l-2 border-purple-300 dark:border-purple-800 ml-2">
                <div *ngFor="let st of pTask.subTasks" class="flex items-center justify-between bg-white dark:bg-gray-700/50 p-2.5 rounded-lg border border-gray-100 dark:border-gray-700 text-xs">
                  <div class="flex items-center gap-2">
                    <lucide-icon name="corner-down-right" class="h-3.5 w-3.5 text-purple-500"></lucide-icon>
                    <span class="font-medium text-gray-800 dark:text-gray-200">{{ st.subTaskTitle }}</span>
                    <span [class]="getPriorityClass(st.subTaskPriority)" class="px-1.5 py-0.5 rounded text-[10px] font-semibold">
                      {{ st.subTaskPriority }}
                    </span>
                  </div>
                  <div class="flex items-center gap-3">
                    <span *ngIf="st.assignees && st.assignees.length > 0" class="inline-flex items-center gap-1 bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded text-[11px] font-medium border border-purple-100 dark:border-purple-800">
                      <lucide-icon name="user" class="h-3 w-3 text-purple-500"></lucide-icon>
                      Child: {{ st.assignees.join(', ') }}
                    </span>
                    <span *ngIf="!st.assignees || st.assignees.length === 0" class="text-gray-400 italic text-[11px]">Unassigned</span>
                    <span [class]="getStatusBadgeClass(st.subTaskStatus)" class="px-2 py-0.5 rounded-full text-[10px] font-semibold">
                      {{ st.subTaskStatus }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      <!-- Configurations Modal (Task Overdue Alert & Google Calendar OAuth) -->
      <div *ngIf="showConfigModal()" class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/50 backdrop-blur-sm" (click)="closeConfigModal()"></div>
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-4xl relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
          <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50/50 dark:bg-gray-700/50 shrink-0">
            <div class="flex items-center gap-2.5">
              <div class="h-9 w-9 rounded-lg bg-slate-100 dark:bg-gray-700 text-slate-700 dark:text-gray-200 flex items-center justify-center">
                <lucide-icon name="settings" class="h-5 w-5"></lucide-icon>
              </div>
              <div>
                <h3 class="text-lg font-semibold text-gray-800 dark:text-white">System Configurations</h3>
                <p class="text-xs text-gray-500 dark:text-gray-400">Manage task overdue alert threshold and Google Calendar OAuth integration</p>
              </div>
            </div>
            <button type="button" (click)="closeConfigModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition">
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <div class="p-6 overflow-y-auto space-y-5">
            <!-- Task Overdue Alert Threshold Setting -->
            <div class="bg-gray-50/70 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-700 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div class="flex items-start gap-3">
                <div class="h-10 w-10 rounded-xl bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <lucide-icon name="clock" class="h-5 w-5"></lucide-icon>
                </div>
                <div>
                  <h4 class="text-base font-semibold text-gray-800 dark:text-white flex flex-wrap items-center gap-2">
                    Task Overdue Alert Days Config
                    <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      Active: &gt; {{ taskService.overdueAlertThresholdDays() }} {{ taskService.overdueAlertThresholdDays() === 1 ? 'Day' : 'Days' }}
                    </span>
                  </h4>
                  <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Highlight overdue tasks on the Tasks board and show the overdue popup modal to the creator &amp; assigned users after this many days past due date.
                  </p>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <div class="flex items-center gap-1 mr-1">
                  @for (preset of [3, 7, 15, 30]; track preset) {
                    <button
                      type="button"
                      (click)="overdueAlertDaysInput = preset"
                      class="px-2.5 py-1 text-xs font-semibold rounded-lg border transition"
                      [ngClass]="
                        overdueAlertDaysInput === preset
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-600'
                      "
                    >
                      {{ preset }}d
                    </button>
                  }
                </div>

                <div class="flex items-center gap-1.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5">
                  <input
                    type="number"
                    min="0"
                    max="365"
                    step="1"
                    [(ngModel)]="overdueAlertDaysInput"
                    class="w-16 bg-transparent text-sm font-bold text-gray-800 dark:text-white text-center focus:outline-none"
                    aria-label="Overdue alert days"
                  />
                  <span class="text-xs text-gray-500 dark:text-gray-400">days</span>
                </div>

                <button
                  type="button"
                  [disabled]="savingOverdueDays()"
                  (click)="saveOverdueAlertDays()"
                  class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition shadow-sm"
                >
                  <lucide-icon [name]="savingOverdueDays() ? 'loader-2' : 'save'" class="h-3.5 w-3.5" [class.animate-spin]="savingOverdueDays()"></lucide-icon>
                  {{ savingOverdueDays() ? 'Saving...' : 'Save' }}
                </button>
              </div>
            </div>

            <!-- Google Calendar OAuth Configuration -->
            <div class="bg-gray-50/70 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
              <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div class="flex items-start gap-3 min-w-0 flex-1">
                  <div class="h-10 w-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <lucide-icon name="calendar-check" class="h-5 w-5"></lucide-icon>
                  </div>
                  <div class="min-w-0">
                    <h4 class="text-base font-semibold text-gray-800 dark:text-white flex flex-wrap items-center gap-2">
                      <span>Google Calendar OAuth Configuration</span>
                      <span class="text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap"
                            [ngClass]="gcalEnabled()
                              ? 'bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600'">
                        {{ gcalEnabled() ? 'Enabled' : 'Disabled' }}
                      </span>
                      <span class="text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap"
                            [ngClass]="gcalConfigured()
                              ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : 'bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'">
                        {{ gcalConfigured() ? 'Configured' : 'Not Configured' }}
                      </span>
                    </h4>
                    <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Enable or disable 2-way Google Calendar sync on the Tasks board. Each user connects their own Google account when enabled.
                    </p>
                  </div>
                </div>
                <div class="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    [attr.aria-checked]="gcalEnabled()"
                    [disabled]="togglingGcalEnabled()"
                    (click)="toggleGcalEnabled()"
                    class="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition disabled:opacity-50 whitespace-nowrap shrink-0"
                    [ngClass]="gcalEnabled()
                      ? 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                      : 'bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100'"
                    title="Enable or disable Google Calendar sync for all users"
                  >
                    <span class="relative inline-flex h-4 w-8 items-center rounded-full transition-colors shrink-0"
                          [ngClass]="gcalEnabled() ? 'bg-emerald-600' : 'bg-gray-400 dark:bg-gray-500'">
                      <span class="inline-block h-3 w-3 transform rounded-full bg-white transition-transform"
                            [ngClass]="gcalEnabled() ? 'translate-x-4' : 'translate-x-0.5'"></span>
                    </span>
                    <span>{{ togglingGcalEnabled() ? 'Updating...' : (gcalEnabled() ? 'Enabled' : 'Disabled') }}</span>
                  </button>

                  <button
                    type="button"
                    [disabled]="savingGcalConfig()"
                    (click)="saveGcalConfig()"
                    class="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition shadow-sm whitespace-nowrap shrink-0"
                  >
                    <lucide-icon [name]="savingGcalConfig() ? 'loader-2' : 'save'" class="h-3.5 w-3.5 shrink-0" [class.animate-spin]="savingGcalConfig()"></lucide-icon>
                    <span>{{ savingGcalConfig() ? 'Saving...' : 'Save OAuth Config' }}</span>
                  </button>
                </div>
              </div>

              <div *ngIf="!gcalEnabled()" class="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <lucide-icon name="alert-circle" class="h-4 w-4 shrink-0"></lucide-icon>
                <span>Google Calendar integration is currently <strong>disabled</strong>. Connect/Sync controls are hidden on the Tasks board and automatic calendar sync is paused.</span>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-gray-200 dark:border-gray-700">
                <div>
                  <label class="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">Google OAuth Client ID</label>
                  <input
                    type="text"
                    [(ngModel)]="gcalForm.clientId"
                    placeholder="1234567890-abc....apps.googleusercontent.com"
                    class="w-full px-3 py-2 text-xs border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-800 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                <div>
                  <div class="flex items-center justify-between gap-2 mb-1.5">
                    <label class="text-xs font-semibold text-gray-600 dark:text-gray-300">Google OAuth Client Secret</label>
                    <span *ngIf="gcalHasSecret()" class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      Saved ••••{{ gcalMaskedSecret().slice(-4) }}
                    </span>
                  </div>
                  <div class="relative">
                    <input
                      [type]="showGcalSecret() ? 'text' : 'password'"
                      [(ngModel)]="gcalForm.clientSecret"
                      [placeholder]="gcalHasSecret() ? 'Leave blank to keep existing secret' : 'Enter Client Secret'"
                      class="w-full px-3 py-2 pr-9 text-xs border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-800 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      (click)="showGcalSecret.set(!showGcalSecret())"
                      class="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                    >
                      <lucide-icon [name]="showGcalSecret() ? 'eye-off' : 'eye'" class="h-3.5 w-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>

                <div class="md:col-span-2">
                  <label class="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">Authorized Redirect URI (Register in Google Cloud Console)</label>
                  <div class="flex items-center gap-2">
                    <input
                      type="text"
                      [(ngModel)]="gcalForm.redirectUri"
                      [placeholder]="gcalDefaultRedirectUri()"
                      class="flex-1 px-3 py-2 text-xs font-mono border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      (click)="copyGcalRedirectUri()"
                      title="Copy Redirect URI"
                      class="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 transition shrink-0 whitespace-nowrap"
                    >
                      <lucide-icon name="copy" class="h-3.5 w-3.5"></lucide-icon>
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="px-6 py-3 border-t border-gray-100 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 flex justify-end shrink-0">
            <button type="button" (click)="closeConfigModal()" class="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition">
              Close
            </button>
          </div>
        </div>
      </div>

      <!-- User Modal -->
      <div *ngIf="showModal()" class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/50 backdrop-blur-sm" (click)="closeModal()"></div>
        
        <!-- Modal Content -->
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50/50 dark:bg-gray-700/50">
                <h3 class="text-lg font-semibold text-gray-800 dark:text-white">
                    {{ editingMode() ? 'Edit User' : 'Add New User' }}
                </h3>
                <button (click)="closeModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition">
                    <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
                </button>
            </div>
            
            <div class="p-6">
                <form (ngSubmit)="saveUser()" autocomplete="off" class="space-y-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name</label>
                        <input type="text" [(ngModel)]="newUser.name" name="fullName" autocomplete="off" required placeholder="Enter full name"
                                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                    </div>

                    <div>
                        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Email / Username</label>
                        <input type="text" [(ngModel)]="newUser.email" name="loginUsername" autocomplete="off" required placeholder="Enter email or username"
                                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                        <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">Used for login</p>
                    </div>

                    <div>
                        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                            {{ editingMode() ? 'New Password (Optional)' : 'Password' }}
                        </label>
                        <input type="password" [(ngModel)]="newUser.password" name="password" autocomplete="new-password"
                               [required]="!editingMode()" placeholder="••••••••"
                                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                        <p *ngIf="editingMode()" class="text-xs text-gray-500 dark:text-gray-400 mt-1">Leave blank to keep existing password. Changing it will log out this user from all devices.</p>
                    </div>

                    <div>
                        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Role</label>
                        <select [(ngModel)]="newUser.role" name="role" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                            <option value="user">User</option>
                            <option value="admin">Admin</option>
                        </select>
                    </div>

                    <div>
                        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Parent User / Manager</label>
                        <select [(ngModel)]="newUser.parentUserId" name="parentUserId" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                            <option [ngValue]="null">None (Top Level User)</option>
                            <ng-container *ngFor="let u of availableParentUsers()">
                                <option [ngValue]="u.id">{{ u.name }} ({{ u.role }})</option>
                            </ng-container>
                        </select>
                        <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">Assign a parent user to establish hierarchy</p>
                    </div>

                    <div class="flex justify-end gap-3 pt-4">
                        <button type="button" (click)="closeModal()" class="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition font-medium">
                            Cancel
                        </button>
                        <button type="submit" [disabled]="loading()" class="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition shadow-sm font-medium disabled:opacity-50 flex items-center gap-2">
                             <lucide-icon *ngIf="loading()" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
                             {{ editingMode() ? 'Update' : 'Create' }}
                        </button>
                    </div>
                </form>
            </div>
        </div>
      </div>

      <!-- Permissions / Module Rights Modal -->
      <div *ngIf="showPermModal()" class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" (click)="closePermModal()"></div>

        <!-- Modal Box -->
        <div class="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-4xl relative z-10 overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200 border border-gray-100 dark:border-gray-700">
          
          <!-- Header -->
          <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50/80 dark:bg-gray-800/80 shrink-0">
            <div>
              <div class="flex items-center gap-2">
                <div class="p-1.5 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 rounded-lg">
                  <lucide-icon name="shield" class="h-5 w-5"></lucide-icon>
                </div>
                <h3 class="text-lg font-bold text-gray-800 dark:text-white">
                  User Module Rights & Permissions
                </h3>
              </div>
              <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Configuring permissions for: <strong class="text-gray-800 dark:text-gray-200">{{ selectedPermUser()?.name }}</strong> 
                <span [class]="selectedPermUser()?.role === 'admin' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'" class="ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold">
                  {{ selectedPermUser()?.role }}
                </span>
              </p>
            </div>
            <button (click)="closePermModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition">
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <!-- Notice for Admin role -->
          <div *ngIf="selectedPermUser()?.role === 'admin'" class="px-6 py-2.5 bg-purple-50 dark:bg-purple-900/20 border-b border-purple-100 dark:border-purple-800/40 flex items-center gap-2 text-xs text-purple-700 dark:text-purple-300 shrink-0">
            <lucide-icon name="shield" class="h-4 w-4 shrink-0"></lucide-icon>
            <span>Note: Administrators hold full permissions across all modules by default. Setting custom permissions defines overrides or future policies.</span>
          </div>

          <!-- Quick Action Toolbar -->
          <div class="px-6 py-3 bg-gray-50/50 dark:bg-gray-900/40 border-b border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
            <div class="flex items-center gap-2">
              <span class="font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider text-[11px]">Quick Actions:</span>
              <button type="button" (click)="toggleAll(true)" class="px-2.5 py-1 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-md font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600 transition shadow-xs">
                Select All Operations
              </button>
              <button type="button" (click)="toggleAll(false)" class="px-2.5 py-1 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-md font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600 transition shadow-xs">
                Clear All
              </button>
            </div>

            <div class="flex items-center gap-1.5">
              <span class="text-gray-400 text-[11px]">Toggle Category:</span>
              <button *ngIf="hasPermCategory('Core')" type="button" (click)="toggleCategory('Core', true)" class="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded font-medium border border-blue-100 dark:border-blue-800 hover:bg-blue-100 transition">
                Core All
              </button>
              <button *ngIf="hasPermCategory('Masters')" type="button" (click)="toggleCategory('Masters', true)" class="px-2 py-0.5 bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 rounded font-medium border border-purple-100 dark:border-purple-800 hover:bg-purple-100 transition">
                Masters All
              </button>
            </div>
          </div>

          <!-- Loading state -->
          <div *ngIf="permLoading()" class="p-12 flex flex-col items-center justify-center gap-3 text-gray-400">
            <lucide-icon name="loader-2" class="h-8 w-8 animate-spin text-indigo-600"></lucide-icon>
            <span class="text-sm">Loading module permissions...</span>
          </div>

          <!-- Permissions Matrix Module Cards -->
          <div *ngIf="!permLoading()" class="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-3">
            <div *ngIf="permissionsList().length === 0" class="p-8 text-center text-sm text-gray-500 dark:text-gray-400">
              No configurable modules are currently enabled in app-config.json.
            </div>
            <div *ngFor="let mod of permissionsList()" class="bg-white dark:bg-gray-800/90 rounded-xl border border-gray-200 dark:border-gray-700/80 p-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition shadow-2xs">
              <div class="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-gray-100 dark:border-gray-700/60">
                <div class="flex items-center gap-3">
                  <label class="flex items-center gap-2 cursor-pointer select-none">
                    <input type="checkbox" [checked]="isModuleAllChecked(mod)" (change)="toggleModuleRow(mod, $event)"
                           class="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer h-4 w-4">
                    <span class="font-bold text-gray-900 dark:text-white text-sm">{{ mod.moduleName }}</span>
                  </label>
                  <span [class]="mod.category === 'Core' ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'" class="px-2 py-0.5 rounded-full text-[10px] font-semibold">
                    {{ mod.category }}
                  </span>
                </div>
                <div class="text-xs text-gray-400 dark:text-gray-500 max-w-md truncate" title="{{ mod.description }}">
                  {{ mod.description }}
                </div>
              </div>

              <!-- Available Operations Badges / Checkboxes -->
              <div class="flex flex-wrap gap-2">
                @for (op of (mod.availableOperations || []); track op.key) {
                  <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition select-none"
                         [ngClass]="mod.operations?.[op.key] ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 shadow-2xs font-semibold' : 'bg-gray-50/70 dark:bg-gray-800/40 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/60'">
                    <input type="checkbox" 
                           [checked]="!!mod.operations?.[op.key]" 
                           (change)="onOperationToggle(mod, op.key, $event)"
                           class="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5">
                    <span>{{ op.label }}</span>
                  </label>
                }
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-6 py-4 border-t border-gray-100 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/80 flex items-center justify-between shrink-0">
            <div class="text-xs text-gray-500 dark:text-gray-400">
              Changes take effect immediately on next page load or session sync.
            </div>
            <div class="flex items-center gap-3">
              <button type="button" (click)="closePermModal()" class="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition font-medium">
                Cancel
              </button>
              <button type="button" (click)="saveUserPermissions()" [disabled]="permSaving() || permLoading()" 
                      class="bg-indigo-600 text-white px-6 py-2 text-sm rounded-lg hover:bg-indigo-700 transition shadow-sm font-medium disabled:opacity-50 flex items-center gap-2">
                <lucide-icon *ngIf="permSaving()" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
                Save Rights & Permissions
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Push & Notification Broadcast Center Modal -->
      <div *ngIf="showBroadcastModal()" class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" (click)="closeBroadcastModal()"></div>

        <div class="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-3xl relative z-10 overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200 border border-gray-100 dark:border-gray-700">
          <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gray-50/80 dark:bg-gray-800/80 shrink-0">
            <div class="flex items-center gap-2.5">
              <div class="p-2 bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-lg">
                <lucide-icon name="megaphone" class="h-5 w-5"></lucide-icon>
              </div>
              <div>
                <h3 class="text-lg font-bold text-gray-800 dark:text-white">Push & Notification Center</h3>
                <p class="text-xs text-gray-500 dark:text-gray-400">Send instant notifications to desktop/mobile PWA subscribers & in-app users</p>
              </div>
            </div>
            <button type="button" (click)="closeBroadcastModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition">
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <div class="flex-1 overflow-y-auto p-6 space-y-6">
            <!-- Stats Cards -->
            <div class="grid grid-cols-3 gap-3">
              <div class="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5">
                <span class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Total Users</span>
                <p class="text-2xl font-bold text-gray-800 dark:text-white mt-0.5">{{ pushStats()?.totalUsers ?? users().length }}</p>
              </div>
              <div class="bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl p-3.5">
                <span class="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Push Users</span>
                <p class="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">{{ pushStats()?.subscribedUsers ?? 0 }}</p>
              </div>
              <div class="bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/40 rounded-xl p-3.5">
                <span class="text-[11px] font-semibold text-purple-600 dark:text-purple-400 uppercase tracking-wider">Active Devices</span>
                <p class="text-2xl font-bold text-purple-700 dark:text-purple-300 mt-0.5">{{ pushStats()?.activeDevices ?? 0 }}</p>
              </div>
            </div>

            <!-- Compose Notification -->
            <form (ngSubmit)="submitBroadcast()" class="space-y-4 bg-gray-50/50 dark:bg-gray-900/30 p-4 rounded-xl border border-gray-200 dark:border-gray-700">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Title</label>
                  <input type="text" [(ngModel)]="broadcastForm.title" name="bTitle" required placeholder="e.g. Important Update"
                         class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500">
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Target Audience</label>
                  <select [(ngModel)]="broadcastForm.targetMode" name="bTargetMode"
                          class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500">
                    <option value="all">All Users</option>
                    <option value="selected">Specific Users</option>
                    <option value="admins">Admins Only</option>
                    <option value="hierarchy">My Hierarchy Sub-Users</option>
                  </select>
                </div>
              </div>

              <div *ngIf="broadcastForm.targetMode === 'selected'" class="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3 max-h-36 overflow-y-auto space-y-1">
                <p class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5">Select Recipient Users:</p>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  <label *ngFor="let u of users()" class="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/60 p-1 rounded">
                    <input type="checkbox" [checked]="isBroadcastUserSelected(u.id)" (change)="toggleBroadcastUser(u.id)"
                           class="rounded border-gray-300 text-purple-600 focus:ring-purple-500">
                    <span class="truncate">{{ u.name }}</span>
                  </label>
                </div>
              </div>

              <div>
                <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Message</label>
                <textarea [(ngModel)]="broadcastForm.message" name="bMessage" rows="3" required placeholder="Write notification message..."
                          class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500 resize-none"></textarea>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Click Action Route (Optional)</label>
                  <select [(ngModel)]="broadcastForm.actionUrl" name="bActionUrl"
                          class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500">
                    <option value="/dashboard">Dashboard</option>
                    <option value="/tasks">Tasks</option>
                    <option value="/files">My Drive</option>
                    <option value="/library">Library</option>
                    <option value="/followups">Followups</option>
                    <option value="/masters/application">Task Master</option>
                  </select>
                </div>
                <div class="flex justify-end">
                  <button type="submit" [disabled]="broadcastSending()"
                          class="bg-purple-600 hover:bg-purple-700 text-white px-5 py-2 text-sm rounded-lg font-medium shadow-sm transition disabled:opacity-50 flex items-center gap-2">
                    <lucide-icon *ngIf="broadcastSending()" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
                    <lucide-icon *ngIf="!broadcastSending()" name="send" class="h-4 w-4"></lucide-icon>
                    Send Notification Now
                  </button>
                </div>
              </div>
            </form>

            <!-- Recent Broadcasts -->
            <div>
              <h4 class="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Recent Sent Broadcasts</h4>
              <div *ngIf="!pushStats()?.recentBroadcasts?.length" class="text-xs text-gray-400 italic py-4 text-center border border-dashed border-gray-200 dark:border-gray-700 rounded-xl">
                No broadcasts sent yet.
              </div>
              <div *ngIf="pushStats()?.recentBroadcasts?.length" class="space-y-2 max-h-48 overflow-y-auto">
                <div *ngFor="let b of pushStats()?.recentBroadcasts" class="p-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <p class="text-sm font-semibold text-gray-800 dark:text-gray-200">{{ b.title }}</p>
                    <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">{{ b.message }}</p>
                  </div>
                  <div class="text-right shrink-0">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300">
                      {{ b.recipientCount }} user(s)
                    </span>
                    <p class="text-[10px] text-gray-400 mt-1">{{ b.sentAt | date:'dd/MM/yyyy, h:mm a' }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
})
export class AdminDashboardComponent implements OnInit {
  auth = inject(AuthService);
  taskService = inject(TaskService);
  toast = inject(ToastService);
  permissionService = inject(PermissionService);
  appConfig = inject(AppConfigService);
  notificationService = inject(NotificationService);
  googleCalendarService = inject(GoogleCalendarService);

  users = signal<User[]>([]);
  userStats = signal<any[]>([]);
  hierarchyTasks = signal<any[]>([]);
  loading = signal(false);
  activeTab = signal<'users' | 'userStats' | 'taskHierarchy'>('users');
  showConfigModal = signal(false);

  // Overdue Alert Days Config state
  overdueAlertDaysInput: number = 7;
  savingOverdueDays = signal(false);

  // Google Calendar OAuth Config state
  gcalEnabled = signal(true);
  togglingGcalEnabled = signal(false);
  gcalConfigured = signal(false);
  gcalHasSecret = signal(false);
  gcalMaskedSecret = signal('');
  gcalDefaultRedirectUri = signal('');
  savingGcalConfig = signal(false);
  showGcalSecret = signal(false);
  gcalForm = {
    clientId: '',
    clientSecret: '',
    redirectUri: ''
  };

  // Push Broadcast Modal state
  showBroadcastModal = signal(false);
  broadcastSending = signal(false);
  pushStats = signal<PushStatsResponse | null>(null);
  broadcastForm: {
    title: string;
    message: string;
    targetMode: 'all' | 'selected' | 'admins' | 'hierarchy';
    targetUserIds: string[];
    actionUrl: string;
  } = {
      title: '',
      message: '',
      targetMode: 'all',
      targetUserIds: [],
      actionUrl: '/dashboard',
    };

  // Permission Modal state
  showPermModal = signal(false);
  permLoading = signal(false);
  permSaving = signal(false);
  selectedPermUser = signal<User | null>(null);
  permissionsList = signal<ModulePermission[]>([]);
  private hiddenPermissions: ModulePermission[] = [];

  newUser: Partial<User> = {
    role: 'user',
    name: '',
    email: '',
    password: ''
  };

  openPermissionsModal(user: User) {
    this.selectedPermUser.set(user);
    this.showPermModal.set(true);
    this.permLoading.set(true);
    this.hiddenPermissions = [];
    this.permissionService.getUserPermissions(user.id).subscribe({
      next: (res) => {
        const all = res.permissions || [];
        const enabled: ModulePermission[] = [];
        const disabled: ModulePermission[] = [];

        for (const mod of all) {
          if (this.appConfig.isModuleEnabled(mod.moduleKey)) {
            enabled.push({
              ...mod,
              moduleName: mod.moduleKey === 'files'
                ? mod.moduleName
                : this.appConfig.getModuleLabel(mod.moduleKey, mod.moduleName)
            });
          } else {
            disabled.push(mod);
          }
        }

        this.hiddenPermissions = disabled;
        this.permissionsList.set(enabled);
        this.permLoading.set(false);
      },
      error: () => {
        this.toast.show('Failed to load user permissions', 'error');
        this.permLoading.set(false);
      }
    });
  }

  closePermModal() {
    this.showPermModal.set(false);
    this.selectedPermUser.set(null);
    this.permissionsList.set([]);
    this.hiddenPermissions = [];
  }

  hasPermCategory(category: string): boolean {
    return this.permissionsList().some(m => m.category === category);
  }

  isModuleAllChecked(mod: ModulePermission): boolean {
    if (!mod.availableOperations || mod.availableOperations.length === 0) return false;
    return mod.availableOperations.every(op => !!mod.operations?.[op.key]);
  }

  toggleModuleRow(mod: ModulePermission, event: Event) {
    const target = event.target as HTMLInputElement;
    const checked = target.checked;
    if (!mod.operations) mod.operations = {};
    for (const op of (mod.availableOperations || [])) {
      mod.operations[op.key] = checked;
    }
    this.syncBaseColumns(mod);
  }

  onOperationToggle(mod: ModulePermission, opKey: string, event: Event) {
    const target = event.target as HTMLInputElement;
    const checked = target.checked;
    if (!mod.operations) mod.operations = {};
    mod.operations[opKey] = checked;

    // Dependency rules
    if (opKey === 'view' && !checked) {
      // Disabling view disables all operations for this module
      for (const op of (mod.availableOperations || [])) {
        mod.operations[op.key] = false;
      }
    } else if (opKey !== 'view' && checked) {
      // Enabling any operation requires view
      mod.operations['view'] = true;
    }

    this.syncBaseColumns(mod);
  }

  private syncBaseColumns(mod: ModulePermission) {
    const ops = mod.operations || {};
    mod.canView = !!ops['view'];
    mod.canAdd = !!(ops['add'] || ops['upload']);
    mod.canUpdate = !!(ops['edit'] || ops['update'] || ops['rename'] || ops['move']);
    mod.canDelete = !!ops['delete'];
  }

  toggleAll(checked: boolean) {
    this.permissionsList.update(list => list.map(m => {
      const ops: Record<string, boolean> = {};
      for (const op of (m.availableOperations || [])) {
        ops[op.key] = checked;
      }
      const updated = { ...m, operations: ops };
      this.syncBaseColumns(updated);
      return updated;
    }));
  }

  toggleCategory(category: string, checked: boolean) {
    this.permissionsList.update(list => list.map(m => {
      if (m.category !== category) return m;
      const ops: Record<string, boolean> = {};
      for (const op of (m.availableOperations || [])) {
        ops[op.key] = checked;
      }
      const updated = { ...m, operations: ops };
      this.syncBaseColumns(updated);
      return updated;
    }));
  }

  saveUserPermissions() {
    const user = this.selectedPermUser();
    if (!user) return;
    this.permSaving.set(true);
    const payload = [...this.permissionsList(), ...this.hiddenPermissions];
    this.permissionService.saveUserPermissions(user.id, payload).subscribe({
      next: () => {
        this.toast.show(`Rights & permissions saved for ${user.name}`, 'success');
        this.permSaving.set(false);
        this.closePermModal();
      },
      error: (err: any) => {
        this.toast.show(err.error?.message || 'Failed to save permissions', 'error');
        this.permSaving.set(false);
      }
    });
  }


  openConfigModal() {
    this.showConfigModal.set(true);
  }

  closeConfigModal() {
    this.showConfigModal.set(false);
  }

  ngOnInit() {
    this.overdueAlertDaysInput = this.taskService.overdueAlertThresholdDays();
    this.taskService.fetchOverdueAlertThreshold().subscribe((days) => {
      this.overdueAlertDaysInput = days;
    });
    this.loadGcalAdminConfig();
    this.loadUsers();
    this.loadUserStats();
    this.loadHierarchyTasks();
  }

  loadGcalAdminConfig() {
    this.googleCalendarService.getAdminConfig().subscribe({
      next: (cfg) => {
        this.gcalEnabled.set(cfg.enabled !== undefined ? !!cfg.enabled : true);
        this.gcalConfigured.set(!!cfg.configured);
        this.gcalHasSecret.set(!!cfg.hasClientSecret);
        this.gcalMaskedSecret.set(cfg.maskedClientSecret || '');
        this.gcalDefaultRedirectUri.set(cfg.defaultRedirectUri || '');
        this.gcalForm.clientId = cfg.clientId || '';
        this.gcalForm.clientSecret = '';
        this.gcalForm.redirectUri = cfg.redirectUri || cfg.defaultRedirectUri || '';
      },
      error: () => { }
    });
  }

  toggleGcalEnabled() {
    if (this.togglingGcalEnabled()) return;
    const nextEnabled = !this.gcalEnabled();
    this.togglingGcalEnabled.set(true);

    this.googleCalendarService.saveAdminConfig({
      enabled: nextEnabled,
      toggleOnly: true
    }).subscribe({
      next: (res) => {
        this.togglingGcalEnabled.set(false);
        this.gcalEnabled.set(res?.enabled !== undefined ? !!res.enabled : nextEnabled);
        this.toast.show(
          res?.message || (this.gcalEnabled() ? 'Google Calendar integration enabled' : 'Google Calendar integration disabled'),
          'success'
        );
      },
      error: (err) => {
        this.togglingGcalEnabled.set(false);
        this.toast.show(err?.error?.message || 'Failed to update Google Calendar status', 'error');
      }
    });
  }

  saveGcalConfig() {
    const clientId = this.gcalForm.clientId.trim();
    const clientSecret = this.gcalForm.clientSecret.trim();
    const redirectUri = this.gcalForm.redirectUri.trim();

    if (!clientId) {
      this.toast.show('Google OAuth Client ID is required', 'error');
      return;
    }
    if (!clientSecret && !this.gcalHasSecret()) {
      this.toast.show('Google OAuth Client Secret is required', 'error');
      return;
    }

    this.savingGcalConfig.set(true);
    this.googleCalendarService.saveAdminConfig({
      clientId,
      clientSecret: clientSecret || undefined,
      redirectUri: redirectUri === this.gcalDefaultRedirectUri() ? '' : redirectUri,
      enabled: this.gcalEnabled()
    }).subscribe({
      next: (res) => {
        this.savingGcalConfig.set(false);
        this.toast.show(res?.message || 'Google Calendar OAuth configuration saved', 'success');
        this.loadGcalAdminConfig();
      },
      error: (err) => {
        this.savingGcalConfig.set(false);
        this.toast.show(err?.error?.message || 'Failed to save Google Calendar OAuth configuration', 'error');
      }
    });
  }

  copyGcalRedirectUri() {
    const uri = (this.gcalForm.redirectUri || this.gcalDefaultRedirectUri() || '').trim();
    if (!uri || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(uri).then(() => {
      this.toast.show('Redirect URI copied to clipboard', 'success');
    }).catch(() => { });
  }

  saveOverdueAlertDays() {
    const parsed = Number(this.overdueAlertDaysInput);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 365 || !Number.isInteger(parsed)) {
      this.toast.show('Please enter a whole number between 0 and 365 days', 'error');
      return;
    }

    this.savingOverdueDays.set(true);
    this.taskService.saveOverdueAlertThreshold(parsed).subscribe({
      next: (res) => {
        this.savingOverdueDays.set(false);
        this.overdueAlertDaysInput = res?.overdueAlertDays ?? parsed;
        this.toast.show(res?.message || `Overdue alert threshold set to ${this.overdueAlertDaysInput} day(s)`, 'success');
      },
      error: (err) => {
        this.savingOverdueDays.set(false);
        this.toast.show(err?.error?.message || 'Failed to save overdue alert threshold', 'error');
      }
    });
  }

  loadUsers() {
    this.auth.getUsers().subscribe(users => {
      this.users.set(users);
    });
  }

  loadUserStats() {
    this.taskService.getUserTaskStats().subscribe(stats => {
      this.userStats.set(buildUserHierarchyTree(stats));
    });
  }

  availableParentUsers(): User[] {
    const all = this.users();
    const editId = this.editingId();
    if (!editId) return all;

    // Exclude self and all descendants to prevent circular hierarchy
    const descendants = getUserDescendantIds(all, String(editId));
    return all.filter(u => String(u.id) !== String(editId) && !descendants.has(String(u.id)));
  }

  loadHierarchyTasks() {
    this.taskService.getHierarchyTasksList().subscribe(tasks => {
      this.hierarchyTasks.set(tasks);
    });
  }

  getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'Done':
      case 'Completed':
        return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300';
      case 'In Progress':
        return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300';
      case 'Review':
        return 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300';
      default:
        return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
    }
  }

  getPriorityClass(priority: string): string {
    switch (priority) {
      case 'High':
        return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300';
      case 'Medium':
        return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
      default:
        return 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
    }
  }

  // State for editing
  showModal = signal(false);
  editingMode = signal(false);
  editingId = signal<string | null>(null);

  openAddModal() {
    this.cancelEdit();
    this.showModal.set(true);
  }

  closeModal() {
    this.showModal.set(false);
    this.cancelEdit();
  }

  // Populate form for editing
  editUser(user: User) {
    this.newUser = {
      name: user.name,
      email: user.email,
      role: user.role,
      parentUserId: user.parentUserId || null,
      password: '' // Keep empty, only send if changing
    };
    this.editingMode.set(true);
    this.editingId.set(user.id);
    this.showModal.set(true);
  }

  cancelEdit() {
    this.newUser = { role: 'user', name: '', email: '', password: '', parentUserId: null };
    this.editingMode.set(false);
    this.editingId.set(null);
  }

  saveUser() { // Renamed from createUser
    if (!this.newUser.name || !this.newUser.email) {
      this.toast.show('Name and Email are required', 'error');
      return;
    }

    if (!this.editingMode() && !this.newUser.password) {
      this.toast.show('Password is required for new users', 'error');
      return;
    }

    this.loading.set(true);

    if (this.editingMode() && this.editingId()) {
      const isSelf = this.editingId() === this.auth.currentUser()?.id;
      const isPasswordChanging = !!this.newUser.password;

      // Update
      const updatePayload: any = {
        id: this.editingId()!,
        name: (this.newUser.name || '').trim(),
        email: (this.newUser.email || '').trim(),
        role: this.newUser.role,
        parentUserId: this.newUser.parentUserId || null,
        password: this.newUser.password // Optional
      };

      this.auth.updateUser(updatePayload).subscribe({
        next: () => {
          if (isSelf && isPasswordChanging) {
            this.toast.show('Your password was changed. You have been logged out from all devices.', 'success', 5000);
            this.auth.forceLogout('Password updated. Please log in with your new password.');
          } else if (isPasswordChanging) {
            this.toast.show('User updated successfully. All active sessions for this user have been terminated.', 'success', 5000);
            this.resetForm();
          } else {
            if (isSelf) {
              this.auth.validateSession().subscribe();
            }
            this.toast.show('User updated successfully', 'success');
            this.resetForm();
          }
        },
        error: (err) => {
          this.toast.show(err.message, 'error');
          this.loading.set(false);
        }
      });
    } else {
      // Create
      const start = {
        ...this.newUser,
        name: (this.newUser.name || '').trim(),
        email: (this.newUser.email || '').trim()
      } as Omit<User, 'id'>;
      this.auth.register(start).subscribe({
        next: () => {
          this.toast.show('User created successfully', 'success');
          this.resetForm();
        },
        error: (err) => {
          this.toast.show(err.message, 'error');
          this.loading.set(false);
        }
      });
    }
  }

  deleteUser(user: User) {
    if (!confirm('Are you sure you want to delete ' + user.name + '?')) return;

    this.loading.set(true);
    this.auth.deleteUser(user.id).subscribe({
      next: () => {
        this.toast.show('User deleted successfully', 'success');
        this.loadUsers();
        this.loadUserStats();
        this.loadHierarchyTasks();
        this.loading.set(false);
      },
      error: (err) => {
        this.toast.show(err.message, 'error');
        this.loading.set(false);
      }
    });
  }

  private resetForm() {
    this.loading.set(false);
    this.showModal.set(false);
    this.loadUsers();
    this.loadUserStats();
    this.loadHierarchyTasks();
    this.newUser = { role: 'user', name: '', email: '', password: '', parentUserId: null };
    this.editingMode.set(false);
    this.editingId.set(null);
  }

  openBroadcastModal() {
    this.showBroadcastModal.set(true);
    this.loadPushStats();
  }

  closeBroadcastModal() {
    this.showBroadcastModal.set(false);
  }

  loadPushStats() {
    this.notificationService.getPushStats().subscribe({
      next: (res) => this.pushStats.set(res),
      error: () => { }
    });
  }

  isBroadcastUserSelected(userId: string): boolean {
    return this.broadcastForm.targetUserIds.includes(String(userId));
  }

  toggleBroadcastUser(userId: string) {
    const id = String(userId);
    if (this.isBroadcastUserSelected(id)) {
      this.broadcastForm.targetUserIds = this.broadcastForm.targetUserIds.filter(u => u !== id);
    } else {
      this.broadcastForm.targetUserIds = [...this.broadcastForm.targetUserIds, id];
    }
  }

  submitBroadcast() {
    if (!this.broadcastForm.title.trim() || !this.broadcastForm.message.trim()) {
      this.toast.show('Title and message are required', 'error');
      return;
    }
    if (this.broadcastForm.targetMode === 'selected' && this.broadcastForm.targetUserIds.length === 0) {
      this.toast.show('Select at least one recipient user', 'error');
      return;
    }

    this.broadcastSending.set(true);
    this.notificationService.sendBroadcast({
      title: this.broadcastForm.title.trim(),
      message: this.broadcastForm.message.trim(),
      targetMode: this.broadcastForm.targetMode,
      targetUserIds: this.broadcastForm.targetUserIds,
      actionUrl: this.broadcastForm.actionUrl || '/dashboard',
      type: 'Broadcast',
    }).subscribe({
      next: (res) => {
        this.broadcastSending.set(false);
        const sent = res?.pushSent ?? 0;
        const failed = res?.pushFailed ?? 0;
        if (failed > 0 && res?.pushError) {
          this.toast.show(
            `Saved for ${res?.deliveredUsers ?? 0} user(s); OS push sent ${sent}, failed ${failed} (${res.pushError})`,
            'warning',
            6000
          );
        } else {
          this.toast.show(
            `Sent to ${res?.deliveredUsers ?? 0} user(s) (${sent} OS push delivered across ${res?.activePushDevices ?? 0} device(s))`,
            'success',
            4000
          );
        }
        this.broadcastForm = {
          title: '',
          message: '',
          targetMode: 'all',
          targetUserIds: [],
          actionUrl: '/dashboard',
        };
        this.loadPushStats();
      },
      error: (err) => {
        this.broadcastSending.set(false);
        this.toast.show(err?.error?.message || 'Failed to send notification', 'error');
      }
    });
  }
}
