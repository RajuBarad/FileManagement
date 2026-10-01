import { Component, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, Router } from '@angular/router';
import { LucideAngularModule, Cloud, Plus, Folder, Upload, FolderUp, FileText, FileSpreadsheet, HardDrive, Clock, Star, Trash2, Users, History } from 'lucide-angular';
import Swal from 'sweetalert2';
import { FileSystemService } from '../../core/services/file-system.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { CreateFolderModalComponent } from '../create-folder-modal/create-folder-modal.component';
import { environment } from '../../../environments/environment';

import { IconsModule } from '../../core/modules/icons.module';
import { FileUploaderService } from '../../core/services/file-uploader.service';
import { ThemeService } from '../../core/services/theme.service';
import { LayoutService } from '../../core/services/layout.service';
import { PermissionService } from '../../core/services/permission.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, IconsModule, CreateFolderModalComponent],
  template: `
    <div class="flex flex-col h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 relative transition-colors duration-300">
      
      <!-- Fixed Header for Logo Alignment (Matches Topbar Height) -->
      <div class="h-16 flex items-center px-6 shrink-0">
        <div class="flex items-center gap-2">
           <lucide-icon name="cloud" class="h-8 w-8 text-blue-600"></lucide-icon>
          <span class="text-xl font-bold text-gray-800 dark:text-white">{{ projectTitle }}</span>
        </div>
      </div>

      <div class="px-6 pb-6">
        
        <div *ngIf="permissionService.canUpload('files')" class="relative">
          <button (click)="toggleNewMenu()" class="w-full bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 rounded-full py-3 px-4 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-gray-700 hover:shadow-md transition shadow-sm mb-2">
            <lucide-icon name="plus" class="h-6 w-6 text-blue-600"></lucide-icon>
            <span class="font-medium">New</span>
          </button>

          <!-- Dropdown -->
          <div *ngIf="showNewMenu()" class="absolute left-0 top-full mt-2 w-56 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-100 dark:border-gray-700 py-2 z-50 animate-in fade-in zoom-in-95 duration-100 origin-top-left">
            <button (click)="openNewFolderModal()" class="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-3 text-gray-700 dark:text-gray-300">
               <lucide-icon name="folder" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
               New Folder
            </button>
            <hr class="my-2 border-gray-100 dark:border-gray-700">
            <button (click)="fileInput.click()" class="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-3 text-gray-700 dark:text-gray-300">
               <lucide-icon name="upload" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
               File Upload
            </button>
            <button (click)="folderInput.click()" class="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-3 text-gray-700 dark:text-gray-300">
               <lucide-icon name="folder-up" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
               Folder Upload
            </button>

          </div>
        </div>

        <input #fileInput type="file" class="hidden" (change)="onFileSelected($event)">
        <input #folderInput type="file" class="hidden" webkitdirectory directory multiple (change)="onFolderSelected($event)">
      </div>
      
      <nav class="flex-1 px-4 space-y-1 overflow-y-auto">
        <a routerLink="/files" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" [routerLinkActiveOptions]="{exact: false}" 
           (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="hard-drive" class="h-5 w-5"></lucide-icon>
          My Drive
        </a>
        <a routerLink="/shared" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="users" class="h-5 w-5"></lucide-icon>
          Shared with me
        </a>
        <a routerLink="/recent" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="clock" class="h-5 w-5"></lucide-icon>
          Recent
        </a>
        <a routerLink="/starred" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="star" class="h-5 w-5"></lucide-icon>
          Starred
        </a>
        <a routerLink="/trash" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="trash-2" class="h-5 w-5"></lucide-icon>
          Trash
        </a>
        <a *ngIf="permissionService.canView('tasks')" routerLink="/tasks" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="check-square" class="h-5 w-5"></lucide-icon>
          Tasks
        </a>
        
        <a *ngIf="permissionService.canView('followups')" routerLink="/followups" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="rotate-ccw" class="h-5 w-5"></lucide-icon>
          Followups
        </a>

        <!-- Library (Shared Knowledge Base - Everyone can access) -->
        <a routerLink="/library" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="book-open" class="h-5 w-5 text-indigo-500"></lucide-icon>
          <span>Library</span>
        </a>

        <!-- Masters Menu (Controlled by Granular Rights) --> 
        <div *ngIf="permissionService.hasAnyMasterPermission()" class="space-y-1">
          <button (click)="toggleMasters()" class="w-full flex items-center justify-between px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
            <div class="flex items-center gap-3">
              <lucide-icon name="layout-grid" class="h-5 w-5"></lucide-icon>
              <span>Masters</span>
            </div>
             <lucide-icon [name]="showMasters() ? 'chevron-up' : 'chevron-down'" class="h-4 w-4 text-gray-400"></lucide-icon>
          </button>
          
          <div *ngIf="showMasters()" class="pl-12 space-y-1">
            <a *ngIf="permissionService.canView('master_country')" routerLink="/masters/country" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Country Master
            </a>
            <a *ngIf="permissionService.canView('master_state')" routerLink="/masters/state" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              State Master
            </a>
            <a *ngIf="permissionService.canView('master_district')" routerLink="/masters/district" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              District Master
            </a>
            <a *ngIf="permissionService.canView('master_taluka')" routerLink="/masters/taluka" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Taluka Master
            </a>
            <a *ngIf="permissionService.canView('master_village')" routerLink="/masters/village" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Village Master
            </a>
            <a *ngIf="permissionService.canView('master_channel')" routerLink="/masters/channel" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Channel Master
            </a>
            <a *ngIf="permissionService.canView('master_followup')" routerLink="/masters/followup" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Followup Master
            </a>
            <a *ngIf="permissionService.canView('master_scope_of_work')" routerLink="/masters/scope-of-work" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Scope of Work Master
            </a>
            <a *ngIf="permissionService.canView('master_client')" routerLink="/masters/client" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Client Master
            </a>
            <a *ngIf="permissionService.canView('master_application')" routerLink="/masters/application" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Task Master
            </a>
            <a *ngIf="permissionService.canView('master_invoice')" routerLink="/masters/invoice" routerLinkActive="text-blue-600 dark:text-blue-400 font-semibold" (click)="layoutService.closeSidebar()"
               class="block py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition">
              Invoice / Bill Master
            </a>
          </div>
        </div>

        <!-- User History / Audit Log Link -->
        <a *ngIf="permissionService.canView('history')" routerLink="/user-history" routerLinkActive="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" (click)="layoutService.closeSidebar()"
           class="flex items-center gap-3 px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
          <lucide-icon name="history" class="h-5 w-5 text-indigo-500"></lucide-icon>
          User History
        </a>
      </nav>
      
      <!-- Storage widget removed -->

      <!-- Theme Toggle -->
      <div class="p-4 border-t border-gray-200 dark:border-gray-800">
         <button (click)="themeService.toggle()" class="w-full flex items-center justify-between px-4 py-3 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition">
            <div class="flex items-center gap-3">
                <lucide-icon [name]="themeService.isDark() ? 'moon' : 'sun'" class="h-5 w-5"></lucide-icon>
                <span>{{ themeService.isDark() ? 'Dark Mode' : 'Light Mode' }}</span>
            </div>
            <div class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                 [ngClass]="themeService.isDark() ? 'bg-blue-600' : 'bg-gray-200'">
                <span class="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
                      [ngClass]="themeService.isDark() ? 'translate-x-6' : 'translate-x-1'"></span>
            </div>
         </button>
      </div>

      <!-- Create Folder Modal with Admin User Sharing -->
      <app-create-folder-modal #folderModal
         (onConfirm)="createFolder($event)">
      </app-create-folder-modal>
    </div>
  `
})
export class SidebarComponent {
  private fileService = inject(FileSystemService);
  public authService = inject(AuthService);
  public permissionService = inject(PermissionService);
  private router = inject(Router);
  private toast = inject(ToastService);
  private uploader = inject(FileUploaderService);
  public themeService = inject(ThemeService);
  public layoutService = inject(LayoutService);

  @ViewChild('folderModal') folderModal!: CreateFolderModalComponent;
  showNewMenu = signal(false);
  showMasters = signal(false);
  projectTitle = environment.projectTitle || 'BVA Drive';

  toggleNewMenu() {
    this.showNewMenu.update(v => !v);
  }

  toggleMasters() {
    this.showMasters.update(v => !v);
  }

  openNewFolderModal() {
    this.showNewMenu.set(false);
    this.folderModal.open();
  }

  createFolder(event: { name: string; sharedUserIds: string[] } | string) {
    const name = typeof event === 'string' ? event : event.name;
    const sharedUserIds = typeof event === 'string' ? [] : (event.sharedUserIds || []);

    this.fileService.createFolder(this.fileService.currentFolderId(), name, sharedUserIds).subscribe({
      next: () => {
        if (sharedUserIds.length > 0) {
          this.toast.show(`Folder created and shared with ${sharedUserIds.length} user(s)`, 'success');
        } else {
          this.toast.show('Folder created successfully', 'success');
        }
      },
      error: () => {}
    });
  }



  onFileSelected(event: Event) {
    this.showNewMenu.set(false);
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.uploader.handleFileInput(Array.from(input.files));
      input.value = '';
    }
  }

  onFolderSelected(event: Event) {
    this.showNewMenu.set(false);
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.uploader.handleFolderInput(Array.from(input.files));
      input.value = '';
    }
  }
}
