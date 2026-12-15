import { Component, OnInit, inject, signal, computed, ViewChild, HostListener, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Dialog, DialogModule } from '@angular/cdk/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { forkJoin, combineLatest } from 'rxjs';
import { FileSystemService } from '../../core/services/file-system.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { FileSystemItem } from '../../core/models/file-system.model';
import { User } from '../../core/models/user.model';
import { LucideAngularModule, ChevronRight, Home, Folder, FolderOpen, Grid, List, Share2, File, FileText, FileSpreadsheet, Image, X, Check, Cloud, Plus, Trash2, Clock, Star, HardDrive, MoreVertical, ChevronDown, Edit3, Download, ExternalLink, FolderUp, Lock, RotateCcw, Users, History, Ban, Eye, Loader2, Music, Video, FileQuestion, AlertTriangle } from 'lucide-angular';
// rotate-ccw for restore
import { ModalComponent } from '../../components/modal/modal.component';
import { VersionHistoryDialogComponent } from '../../components/version-history-dialog/version-history-dialog';
import { MoveDialogComponent } from '../../components/move-dialog/move-dialog.component';
import Swal from 'sweetalert2';

import { FileUploaderService } from '../../core/services/file-uploader.service';
import { IconsModule } from '../../core/modules/icons.module';
import { FilePreviewService } from '../../core/services/file-preview.service';
import { NotificationService } from '../../core/services/notification.service';
import { PermissionService } from '../../core/services/permission.service';
import { formatDateTimeDdMmYyyy } from '../../core/utils/date-format.util';

@Component({
  selector: 'app-file-manager',
  standalone: true,
  imports: [
    CommonModule,
    IconsModule,
    FormsModule,
    ModalComponent,
    DialogModule
  ],
  template: `
    <div class="h-full flex flex-col relative" (click)="closeContextMenu()">
      <!-- Drag Overlay -->
      <div *ngIf="isDragging()" class="absolute inset-0 bg-blue-50/90 z-[100] flex flex-col items-center justify-center border-4 border-blue-500 border-dashed rounded-lg animate-in fade-in duration-200 pointer-events-none">
         <div class="bg-white p-6 rounded-full shadow-lg mb-4 animate-bounce">
            <lucide-icon name="cloud" class="h-12 w-12 text-blue-600"></lucide-icon>
         </div>
         <h3 class="text-2xl font-bold text-blue-700">Drop files here</h3>
         <p class="text-blue-500 mt-2">Upload to current folder</p>
      </div>
      <!-- Toolbar -->
      <!-- Toolbar with Breadcrumbs -->
      <div class="flex items-center justify-between mb-2 px-1 gap-4">
         <!-- Breadcrumbs -->
         <div class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
            <div (click)="navigateRoot()" class="flex items-center gap-1 cursor-pointer hover:text-blue-600 transition font-medium flex-shrink-0">
               <lucide-icon [name]="breadcrumbRootLabel() === 'Shared with me' ? 'users' : 'home'" class="h-4 w-4"></lucide-icon>
               <span>{{ breadcrumbRootLabel() }}</span>
            </div>
            
            @for (crumb of breadcrumbs(); track crumb.id) {
               <lucide-icon name="chevron-right" class="h-4 w-4 text-gray-400 flex-shrink-0"></lucide-icon>
               <div class="flex items-center gap-1 min-w-0">
                  <span (click)="navigateToFolder(crumb.id)" 
                        [class.font-bold]="crumb.id === fileService.currentFolderId()"
                        class="cursor-pointer hover:text-blue-600 hover:underline transition truncate max-w-[150px]">
                     {{ crumb.name }}
                  </span>
               </div>
            }
         </div>

        <div class="flex items-center gap-4 flex-shrink-0">
             <div class="flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
              <button class="p-1.5 rounded-md transition" [class.bg-white]="viewMode() === 'grid'" [class.dark:bg-gray-700]="viewMode() === 'grid'" [class.shadow-sm]="viewMode() === 'grid'" (click)="viewMode.set('grid')">
                <lucide-icon name="grid" class="h-5 w-5 text-gray-600 dark:text-gray-400"></lucide-icon>
              </button>
              <button class="p-1.5 rounded-md transition" [class.bg-white]="viewMode() === 'list'" [class.dark:bg-gray-700]="viewMode() === 'list'" [class.shadow-sm]="viewMode() === 'list'" (click)="viewMode.set('list')">
                <lucide-icon name="list" class="h-5 w-5 text-gray-600 dark:text-gray-400"></lucide-icon>
              </button>
            </div>
        </div>
      </div>

      <!-- Content -->
      <div class="flex-1 overflow-auto pb-10" (scroll)="onScroll($event)">
        <!-- Grid View -->
        <div *ngIf="viewMode() === 'grid'" class="space-y-8">
          
          <!-- Folders Section -->
          <div *ngIf="folders().length > 0">
             <div class="flex items-center justify-between mb-4">
                <h3 class="text-gray-500 font-medium text-sm">Folders</h3>
             </div>
             
             <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              @for (item of folders(); track item.id) {
                <div class="group bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:shadow-sm transition cursor-pointer flex items-center justify-between p-3 relative"
                     [draggable]="true"
                     (dragstart)="onDragStart($event, item)"
                     (dragover)="onDragOverFolder($event, item)"
                     (dragleave)="onDragLeaveFolder($event)"
                     (drop)="onDropOnFolder($event, item)"
                     (dragend)="onDragEnd()"
                     (contextmenu)="$event.preventDefault(); openContextMenu($event, item)"
                     (dblclick)="onItemClick(item)">
                    
                    <div class="flex items-center gap-3 flex-1 min-w-0 pointer-events-none">
                        <div class="text-gray-500 relative">
                           <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 fill-gray-500 text-gray-500 dark:text-gray-400 dark:fill-gray-400/20"></lucide-icon>
                           <div *ngIf="item.isLocked" class="absolute -top-1 -right-1 bg-red-500 rounded-full p-0.5 border border-white" [title]="'Locked by ' + item.lockedByUserName">
                              <lucide-icon name="lock" class="h-2 w-2 text-white"></lucide-icon>
                           </div>
                           <div *ngIf="item.accessType === 'Shared' || item.isShared" class="absolute -bottom-1 -right-1 bg-blue-100 rounded-full p-0.5 border border-white" title="Shared">
                              <lucide-icon name="users" class="h-2 w-2 text-blue-600"></lucide-icon>
                           </div>
                        </div>
                        <span class="font-medium text-sm text-gray-700 dark:text-gray-200 truncate">{{ item.name }}</span>
                    </div>

                    <button class="p-1.5 hover:bg-gray-200 rounded-full text-gray-500 opacity-0 group-hover:opacity-100 transition focus:opacity-100"
                            (click)="$event.stopPropagation(); openContextMenu($event, item)">
                       <lucide-icon name="more-vertical" class="h-4 w-4"></lucide-icon>
                    </button>
                    
                    <!-- Inline Context Menu (if easier than global) -->
                </div>
              }
             </div>
          </div>

          <!-- Files Section -->
          <div *ngIf="filesList().length > 0 || fileService.isLoading()">
             <div class="flex items-center justify-between mb-4">
                 <h3 class="text-gray-500 font-medium text-sm">Files</h3>
             </div>

             <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
                <table class="w-full text-left border-collapse">
                   <thead class="text-xs font-medium text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50">
                     <tr>
                       <th class="px-4 py-3 font-medium w-1/2">Name</th>
                       <th class="px-4 py-3 font-medium w-24">Size</th>
                       <th class="px-4 py-3 font-medium w-48">Date modified</th>
                       <th class="px-4 py-3 font-medium w-40">Owner</th>
                       <th class="px-4 py-3 font-medium w-10"></th>
                     </tr>
                   </thead>
                   <tbody class="divide-y divide-gray-100 dark:divide-gray-700 text-sm">
                     @for (item of filesList(); track item.id) {
                       <tr (dblclick)="onItemClick(item)" class="group hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition select-none"
                           [draggable]="true"
                           (dragstart)="onDragStart($event, item)"
                           (dragend)="onDragEnd()"
                           (contextmenu)="$event.preventDefault(); openContextMenu($event, item)">
                         <td class="px-4 py-3">
                           <div class="flex items-center gap-3">
                              <lucide-icon [name]="getIcon(item.type)" [class]="'h-5 w-5 ' + getIconColor(item.type)"></lucide-icon>
                             <span class="font-medium text-gray-700 dark:text-gray-200 truncate max-w-[300px]">{{ item.name }}</span>
                             <lucide-icon *ngIf="item.accessType === 'Shared' || item.isShared" name="users" class="h-4 w-4 text-blue-500 ml-2" title="Shared"></lucide-icon>
                           </div>
                         </td>
                         <td class="px-4 py-3 text-gray-500 text-sm">{{ formatSize(item.size) }}</td>
                         <td class="px-4 py-3 text-gray-500">
                           {{ item.lastModified | date:'dd/MM/yyyy, h:mm a' }}
                         </td>
                         <td class="px-4 py-3">
                            <div class="flex items-center gap-2">
                               <div class="h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold border border-gray-100"
                                    [class.bg-blue-100]="item.ownerId === authService.currentUser()?.id"
                                    [class.text-blue-700]="item.ownerId === authService.currentUser()?.id"
                                    [class.bg-orange-100]="item.ownerId !== authService.currentUser()?.id"
                                    [class.text-orange-700]="item.ownerId !== authService.currentUser()?.id">
                              {{ (item.ownerId === authService.currentUser()?.id ? 'Me' : (item.ownerName ? item.ownerName.substring(0, 1) : 'O')) | uppercase }}
                           </div>
                           <span class="text-gray-500 text-xs">{{ item.ownerId === authService.currentUser()?.id ? 'me' : item.ownerName }}</span>
                        </div>
                         </td>
                         <td class="px-4 py-3 text-right">
                             <div class="flex items-center justify-end gap-1">
                                <button class="p-1.5 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600 transition opacity-0 group-hover:opacity-100 focus:opacity-100"
                                        (click)="$event.stopPropagation(); openContextMenu($event, item)">
                                   <lucide-icon name="more-vertical" class="h-4 w-4"></lucide-icon>
                                </button>
                             </div>
                         </td>
                       </tr>
                     }
                      
                      <!-- Skeleton Rows for Grid View (List Style) -->
                      <ng-container *ngIf="fileService.isLoading()">
                        @for (i of [1,2,3,4,5]; track i) {
                           <tr class="animate-pulse border-b border-gray-100 dark:border-gray-700">
                             <td class="px-4 py-2">
                               <div class="flex items-center gap-3">
                                  <div class="h-5 w-5 rounded bg-gray-200 dark:bg-gray-700"></div>
                                  <div class="h-4 w-32 bg-gray-200 dark:bg-gray-700 rounded"></div>
                               </div>
                             </td>
                             <td class="px-4 py-3 text-gray-500 text-sm"><div class="h-4 w-16 bg-gray-200 dark:bg-gray-700 rounded"></div></td>
                             <td class="px-4 py-3 text-gray-500"><div class="h-4 w-24 bg-gray-200 dark:bg-gray-700 rounded"></div></td>
                             <td class="px-4 py-3"><div class="h-6 w-6 rounded-full bg-gray-200 dark:bg-gray-700"></div></td>
                             <td class="px-4 py-3"></td>
                           </tr>
                        }
                      </ng-container>
                    </tbody>
                </table>
             </div>
          </div>
          
          <div *ngIf="items().length === 0 && !fileService.isLoading()" class="text-center py-10 text-gray-400">
            Folder is empty
          </div>
          <!-- Skeleton Loader (Grid) -->
           <!-- Skeleton Loader (Unified List Style) -->
           <!-- Skeleton Loader Removed (Moved inside table) -->
        </div>

        <!-- List View -->
        <div *ngIf="viewMode() === 'list'" class="space-y-4">
           <div class="bg-white dark:bg-gray-800 rounded-lg overflow-x-auto border border-gray-200 dark:border-gray-700">
             <table class="w-full text-left border-collapse min-w-[600px] md:min-w-0">
               <thead class="text-xs font-medium text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                 <tr>
                   <th class="px-4 py-3 font-medium w-full md:w-1/2">Name</th>
                   <th class="py-3 px-4 text-left font-medium text-gray-500 dark:text-gray-400 hidden md:table-cell">Size</th>
              <th class="py-3 px-4 text-left font-medium text-gray-500 dark:text-gray-400 hidden md:table-cell">
                  {{ isTrashView() ? 'Deleted Date' : 'Date Modified' }}
              </th>
              <th class="py-3 px-4 text-left font-medium text-gray-500 dark:text-gray-400 hidden md:table-cell">
                  {{ isTrashView() ? 'Deleted By' : 'Owner' }}
              </th>
              <th class="py-3 px-4 text-right font-medium text-gray-500 dark:text-gray-400 rounded-tr-xl"></th>
                 </tr>
               </thead>
               <tbody class="divide-y divide-gray-100 dark:divide-gray-700 text-sm">
                 <!-- Folders -->
                 @for (item of folders(); track item.id) {
                   <tr (dblclick)="onItemClick(item)" class="group hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition select-none"
                       (contextmenu)="$event.preventDefault(); openContextMenu($event, item)"
                        [draggable]="true"
                        (dragstart)="onDragStart($event, item)"
                        (dragover)="onDragOverFolder($event, item)"
                        (dragleave)="onDragLeaveFolder($event)"
                        (drop)="onDropOnFolder($event, item)"
                        (dragend)="onDragEnd()">
                     <td class="px-4 py-2">
                       <div class="flex items-center gap-3 pointer-events-none">
                         <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-gray-500 dark:text-gray-400 fill-gray-500/20 dark:fill-gray-400/10 flex-shrink-0"></lucide-icon>
                         <span class="font-medium text-gray-700 dark:text-gray-200 truncate max-w-[200px] md:max-w-[300px]">{{ item.name }}</span>
                         <lucide-icon *ngIf="item.accessType === 'Shared' || item.isShared" name="users" class="h-4 w-4 text-blue-500 ml-2" title="Shared"></lucide-icon>
                       </div>
                     </td>
                     <td class="py-3 px-4 text-gray-500 dark:text-gray-400 hidden md:table-cell">{{ formatSize(item.size, item.type === 'folder') }}</td>
              <td class="py-3 px-4 text-gray-500 dark:text-gray-400 hidden md:table-cell">
                  {{ (isTrashView() ? item.deletedAt : (item.lastModified || item.lockedOn)) | date:'dd/MM/yyyy' }}
              </td>
              <td class="py-3 px-4 hidden md:table-cell">
                  <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium"
                        [ngClass]="{'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300': isOwner(item), 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300': !isOwner(item)}">
                      {{ isTrashView() ? (item.deletedByName || 'Unknown') : item.ownerName }}
                  </span>
              </td>
                   <td class="px-4 py-2 text-right">
                      <button class="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
                              (click)="$event.stopPropagation(); openContextMenu($event, item)">
                         <lucide-icon name="more-vertical" class="h-4 w-4"></lucide-icon>
                      </button>
                   </td>
                   </tr>
                 }
                 
                 <!-- Files -->
                 @for (item of filesList(); track item.id) {
                   <tr (dblclick)="onItemClick(item)" class="group hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition select-none"
                       (contextmenu)="$event.preventDefault(); openContextMenu($event, item)"
                        [draggable]="true"
                        (dragstart)="onDragStart($event, item)"
                        (dragend)="onDragEnd()">
                     <td class="px-4 py-2">
                       <div class="flex items-center gap-3">
                          <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-red-500 flex-shrink-0" *ngIf="item.type === 'pdf'"></lucide-icon>
                          <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-blue-500 flex-shrink-0" *ngIf="item.type === 'doc'"></lucide-icon>
                          <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-green-500 flex-shrink-0" *ngIf="item.type === 'sheet'"></lucide-icon>
                          <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-purple-500 flex-shrink-0" *ngIf="item.type === 'image'"></lucide-icon>
                          <lucide-icon [name]="getIcon(item.type)" class="h-5 w-5 text-gray-500 dark:text-gray-400 flex-shrink-0" *ngIf="!['pdf','doc','sheet','image'].includes(item.type)"></lucide-icon>
                         <span class="font-medium text-gray-700 dark:text-gray-200 truncate max-w-[200px] md:max-w-[300px]">{{ item.name }}</span>
                       </div>
                     </td>
                     <td class="px-4 py-2 text-gray-500 dark:text-gray-400 text-sm hidden md:table-cell">{{ formatSize(item.size) }}</td>
                     <td class="px-4 py-2 text-gray-500 dark:text-gray-400 hidden md:table-cell">
                       {{ item.lastModified | date:'dd/MM/yyyy, h:mm a' }}
                     </td>
                     <td class="px-4 py-2 hidden md:table-cell">
                        <div class="flex items-center gap-2">
                           <div class="h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold border border-gray-100 dark:border-gray-700"
                                [class.bg-blue-100]="item.ownerId === authService.currentUser()?.id"
                                [class.text-blue-700]="item.ownerId === authService.currentUser()?.id"
                                [class.bg-orange-100]="item.ownerId !== authService.currentUser()?.id"
                                [class.text-orange-700]="item.ownerId !== authService.currentUser()?.id"
                                [class.dark:bg-blue-900_30]="item.ownerId === authService.currentUser()?.id"
                                [class.dark:text-blue-300]="item.ownerId === authService.currentUser()?.id"
                                [class.dark:bg-orange-900_30]="item.ownerId !== authService.currentUser()?.id"
                                [class.dark:text-orange-300]="item.ownerId !== authService.currentUser()?.id">
                             {{ (item.ownerId === authService.currentUser()?.id ? 'Me' : (item.ownerName ? item.ownerName.substring(0, 1) : 'O')) | uppercase }}
                           </div>
                           <span class="text-gray-500 dark:text-gray-400 text-xs">{{ item.ownerId === authService.currentUser()?.id ? 'me' : item.ownerName }}</span>
                        </div>
                         </td>
                         <td class="px-4 py-2">
                             <div class="flex items-center justify-end gap-1">
                                <button class="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
                                        (click)="$event.stopPropagation(); openContextMenu($event, item)">
                                   <lucide-icon name="more-vertical" class="h-4 w-4"></lucide-icon>
                                </button>
                             </div>
                         </td>
                       </tr>
                     }
                      <ng-container *ngIf="fileService.isLoading()">
                        @for (i of [1,2,3,4,5]; track i) {
                           <tr class="animate-pulse border-b border-gray-100 dark:border-gray-700">
                             <td class="px-4 py-2">
                               <div class="flex items-center gap-3">
                                  <div class="h-5 w-5 rounded bg-gray-200 dark:bg-gray-700"></div>
                                  <div class="h-4 w-32 bg-gray-200 dark:bg-gray-700 rounded"></div>
                               </div>
                             </td>
                             <td class="px-4 py-2 hidden md:table-cell"><div class="h-4 w-16 bg-gray-200 dark:bg-gray-700 rounded"></div></td>
                             <td class="px-4 py-2 hidden md:table-cell"><div class="h-4 w-24 bg-gray-200 dark:bg-gray-700 rounded"></div></td>
                             <td class="px-4 py-2 hidden md:table-cell"><div class="h-6 w-6 rounded-full bg-gray-200 dark:bg-gray-700"></div></td>
                             <td class="px-4 py-2"></td>
                           </tr>
                        }
                     </ng-container>

                    </tbody>
             </table>
             
             <div *ngIf="items().length === 0 && !fileService.isLoading()" class="text-center py-10 text-gray-400">
                 Folder is empty
             </div>
           </div>
        </div>
      </div>

      <!-- Context Menu -->
      <div *ngIf="contextMenuVisible()" 
           class="fixed bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-100 dark:border-gray-700 py-1 z-50 min-w-[200px] animate-in fade-in zoom-in-95 duration-100"
           [style.left.px]="contextMenuPosition().x"
           [style.top.px]="contextMenuPosition().y">
         
          <div class="px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <h3 class="font-medium text-gray-900 dark:text-gray-100 truncate">{{ selectedItem()?.name }}</h3>
          </div>

          <button *ngIf="selectedItem()?.type !== 'folder'" (click)="openPreview(selectedItem()!)" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <lucide-icon name="eye" class="h-4 w-4 text-gray-500"></lucide-icon>
              Preview
          </button>

          <button *ngIf="!isTrashView() && selectedItem()?.accessType !== 'Shared' && permissionService.canShare('files')" (click)="openShareModal(selectedItem()!)" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 first:rounded-t-lg">
              <lucide-icon name="share-2" class="h-4 w-4 text-blue-500"></lucide-icon>
              Share
          </button>

          <button *ngIf="!isTrashView() && permissionService.canDownload('files')" (click)="downloadSelectedItem()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <lucide-icon name="download" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
              Download
          </button>
          
          <button *ngIf="!isTrashView() && permissionService.canStar('files')" (click)="toggleStar(selectedItem()!)" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
             <lucide-icon [name]="selectedItem()?.isStarred ? 'star' : 'star'" [class]="selectedItem()?.isStarred ? 'h-4 w-4 text-yellow-400 fill-current' : 'h-4 w-4 text-gray-500 dark:text-gray-400'"></lucide-icon>
             {{ selectedItem()?.isStarred ? 'Remove from Starred' : 'Add to Starred' }}
          </button>

          <button *ngIf="!isTrashView() && selectedItem()?.type !== 'folder'" (click)="openVersionHistory()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
             <lucide-icon name="clock" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
             Version History
          </button>

          <div *ngIf="isTrashView()" class="my-1 border-t border-gray-100 dark:border-gray-700"></div>

          <button *ngIf="isTrashView()" (click)="restoreSelectedItem()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
             <lucide-icon name="rotate-ccw" class="h-4 w-4 text-green-500"></lucide-icon>
             Restore
          </button>

          <button *ngIf="isTrashView() && authService.isAdmin()" (click)="deletePermanentSelectedItem()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30">
             <lucide-icon name="trash-2" class="h-4 w-4 text-red-500"></lucide-icon>
             Delete Permanently
          </button>

          <button *ngIf="!isTrashView() && permissionService.canMove('files')" (click)="openMoveDialog()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <lucide-icon name="folder-up" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
             Move
          </button>

          <button *ngIf="!isTrashView() && selectedItem()?.accessType !== 'Shared' && permissionService.can('files', 'rename')" (click)="renameSelectedItem()" class="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <lucide-icon name="edit-3" class="h-4 w-4 text-gray-500 dark:text-gray-400"></lucide-icon>
             Rename
          </button>

         <div *ngIf="!isTrashView()" class="my-1 border-t border-gray-100 dark:border-gray-700"></div>

          <button *ngIf="!isTrashView() && selectedItem()?.accessType !== 'Shared' && permissionService.canDelete('files')" (click)="deleteSelectedItem()" class="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-900/30 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
             <lucide-icon name="trash-2" class="h-4 w-4 text-red-500"></lucide-icon>
             Delete
          </button>

         <div class="my-1 border-t border-gray-100" *ngIf="selectedItem()?.isLocked && (authService.isAdmin() || selectedItem()?.lockedByUserId === authService.currentUser()?.id)"></div>

          <button *ngIf="selectedItem()?.isLocked && (authService.isAdmin() || selectedItem()?.lockedByUserId == authService.currentUser()?.id)" 
                  (click)="unlockSelectedItem()" 
                  class="w-full text-left px-4 py-2 hover:bg-orange-50 dark:hover:bg-orange-900/30 flex items-center gap-2 text-sm text-orange-600 dark:text-orange-400">
              <lucide-icon name="lock" class="h-4 w-4 text-orange-500"></lucide-icon>
              Unlock File
          </button>
      </div>

      <!-- Share Modal (Existing) -->
      <div *ngIf="showShareModal()" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <!-- ... existing share modal content ... -->
          <div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md overflow-hidden animate-fade-in-up">
              <div class="p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center">
                 <h3 class="text-lg font-semibold text-gray-800 dark:text-gray-100">Share "{{ selectedItem()?.name }}"</h3>
                 <button (click)="closeShareModal()" class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                   <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
                </button>
             </div>
             
             <div class="p-6">
                <div class="mb-4">
                   <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Select Users</label>
                   <div class="max-h-48 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg divide-y divide-gray-100 dark:divide-gray-700">
                      @for (user of users(); track user.id) {
                         <div *ngIf="user.id !== authService.currentUser()?.id" 
                              class="flex items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                              (click)="toggleUserSelection(user.id)">
                            <div class="flex items-center gap-3">
                               <div class="h-8 w-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs font-bold">
                                  {{ user.name.substring(0, 2).toUpperCase() }}
                               </div>
                               <div class="text-sm">
                                  <p class="font-medium text-gray-800 dark:text-gray-200">{{ user.name }}</p>
                                  <p class="text-gray-500 dark:text-gray-400 text-xs">{{ user.email }}</p>
                               </div>
                            </div>
                            <div class="h-5 w-5 border-2 rounded-full flex items-center justify-center transition"
                                 [class.border-blue-500]="selectedUserIds().has(user.id)"
                                 [class.bg-blue-500]="selectedUserIds().has(user.id)">
                               <lucide-icon *ngIf="selectedUserIds().has(user.id)" name="check" class="h-3 w-3 text-white"></lucide-icon> 
                            </div>
                         </div>
                      }
                   </div>
                </div>
                
                <div class="flex justify-end gap-3">
                   <button (click)="closeShareModal()" class="px-4 py-2 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg font-medium text-sm">Cancel</button>
                   <button (click)="confirmShare()" class="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium text-sm hover:bg-blue-700 shadow-sm disabled:opacity-50">
                      Save
                   </button>
                </div>
             </div>
          </div>
      </div>
      <app-modal #renameModal
          title="Rename"
          placeholder="Enter new name"
          actionButtonText="Rename"
          (onConfirm)="onRenameConfirm($event)">
      </app-modal>
    </div>
  `
})
export class FileManagerComponent implements OnInit {
  public fileService = inject(FileSystemService);
  public authService = inject(AuthService);
  public permissionService = inject(PermissionService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private uploader = inject(FileUploaderService);
  private dialog = inject(Dialog);
  private previewService = inject(FilePreviewService);



  isDragging = signal(false);
  draggedItem = signal<FileSystemItem | null>(null);

  @HostListener('dragover', ['$event'])
  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    
    // Only trigger upload overlay if dragging external files
    const isFileDrag = event.dataTransfer?.types.includes('Files');
    if (isFileDrag) {
      this.isDragging.set(true);
    }
  }

  @HostListener('dragleave', ['$event'])
  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.relatedTarget === null) {
      this.isDragging.set(false);
    }
  }

  @HostListener('drop', ['$event'])
  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragging.set(false);

    if (event.dataTransfer?.items) {
      this.uploader.handleDroppedItems(event.dataTransfer.items);
    }
  }

  // INTERNAL DRAG & DROP HANDLERS
  onDragStart(event: DragEvent, item: FileSystemItem) {
    // Save item ID in transfer
    event.dataTransfer?.setData('text/plain', item.id);
    this.draggedItem.set(item);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

    onDragOverFolder(event: DragEvent, folder: FileSystemItem) {
    event.preventDefault();
    event.stopPropagation();
    
    if (folder.type !== 'folder') return;
    
    const dragItem = this.draggedItem();
    if (dragItem && dragItem.id === folder.id) return; // Can't drop on itself

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    
    const element = event.currentTarget as HTMLElement;
    element.classList.add('bg-blue-50/80', 'dark:bg-blue-900/40', 'border-2', 'border-blue-500', 'border-dashed', 'scale-105', 'shadow-md', 'z-10');
  }

  onDragLeaveFolder(event: DragEvent) {
    const element = event.currentTarget as HTMLElement;
    element.classList.remove('bg-blue-50/80', 'dark:bg-blue-900/40', 'border-2', 'border-blue-500', 'border-dashed', 'scale-105', 'shadow-md', 'z-10');
  }

  onDropOnFolder(event: DragEvent, targetFolder: FileSystemItem) {
    event.preventDefault();
    event.stopPropagation();
    this.onDragLeaveFolder(event); // Clean up style

    const itemId = event.dataTransfer?.getData('text/plain');
    if (!itemId || itemId === targetFolder.id) return;

    this.fileService.moveItem(itemId, targetFolder.id).subscribe({
      next: () => {
        this.toast.show('Item moved successfully', 'success');
        this.loadItems(this.fileService.currentFolderId());
      }
    });
    this.draggedItem.set(null);
  }

  onDragEnd() {
    this.draggedItem.set(null);
  }

  @ViewChild('renameModal') renameModal!: ModalComponent;

  // items = signal<FileSystemItem[]>([]); // Removed local signal
  items = this.fileService.files; // Use service signal directly

  folders = computed(() => this.items().filter(params => params.type === 'folder'));
  filesList = computed(() => this.items().filter(params => params.type !== 'folder'));

  currentSection = signal<string>('files'); // files, shared, starred, trash

  breadcrumbs = signal<{ id: string, name: string, ownerId: any }[]>([]);

  // Computed label for the root breadcrumb
  breadcrumbRootLabel = computed(() => {
    // If explicit section (root view)
    if (this.currentSection() === 'shared') return 'Shared with me';
    if (this.currentSection() === 'starred') return 'Starred';
    if (this.currentSection() === 'trash') return 'Trash';

    // Deep folder navigation context logic
    const crumbs = this.breadcrumbs();
    const currentUser = this.authService.currentUser();

    // If we have breadcrumbs and the top-level folder is NOT owned by me, it's "Shared with me"
    if (crumbs.length > 0 && currentUser && crumbs[0].ownerId != currentUser.id) {
      return 'Shared with me';
    }
    return 'My Drive';
  });

  viewMode = signal<'grid' | 'list'>((localStorage.getItem('fileManagerViewMode') as 'grid' | 'list') || 'grid');

  // Pagination State
  currentPage = signal(1);
  // isLoading = signal(false); // Moved to Service
  hasMore = signal(true);
  pageSize = 50;

  constructor() {
    effect(() => {
      localStorage.setItem('fileManagerViewMode', this.viewMode());
    });

    // Reset pagination when search query changes
    effect(() => {
      const query = this.fileService.currentSearchQuery();
      const isSearching = this.fileService.isSearching();
      const files = this.fileService.files();
      const isLoading = this.fileService.isLoading();

      if (isSearching) {
        // If a new search starts (query changes implicitly handled by isSearching toggle often, 
        // but strictly we should watch query too. The previous code watched query but didn't use it.)
        // We reset to page 1.
        // Also, if we have results and it's less than limit, disable hasMore.
        if (this.currentPage() === 1 && !isLoading && files.length < 15) {
          this.hasMore.set(false);
        } else if (this.currentPage() === 1 && isLoading) {
          // Resetting for new search
          this.hasMore.set(true);
        }
      }
    }, { allowSignalWrites: true });
  }

  // Sharing Logic
  showShareModal = signal(false);
  selectedItem = signal<FileSystemItem | null>(null);
  users = signal<User[]>([]);
  selectedUserIds = signal<Set<string>>(new Set()); // Using generic set for IDs
  originalSharedUserIds = signal<Set<string>>(new Set());

  // Context Menu Logic
  contextMenuVisible = signal(false);
  contextMenuPosition = signal<{ x: number, y: number }>({ x: 0, y: 0 });

  openContextMenu(event: MouseEvent, item: FileSystemItem) {
    event.preventDefault();
    event.stopPropagation();

    // Always find the latest version of the item from our signal to ensure state (isStarred, etc) is fresh
    const freshItem = this.items().find(f => f.id === item.id) || item;
    this.selectedItem.set(freshItem);

    const menuWidth = 220; // Approximate width of the context menu
    const menuHeight = 300; // Approximate height of the context menu
    let x = event.clientX;
    let y = event.clientY;

    // Check right boundary
    if (x + menuWidth > window.innerWidth) {
      x = window.innerWidth - menuWidth - 10; // Shift left with padding
    }

    // Check bottom boundary
    if (y + menuHeight > window.innerHeight) {
      y = window.innerHeight - menuHeight - 10; // Shift up with padding
    }

    this.contextMenuPosition.set({ x, y });
    this.contextMenuVisible.set(true);
  }

  closeContextMenu() {
    this.contextMenuVisible.set(false);
  }



  toggleStar(item: FileSystemItem) {
    if (!item) return;
    this.fileService.toggleStar(item.id).subscribe((isStarred) => {
      // Update the selected item immediately so context menu would be correct if reopened
      this.selectedItem.update(current => {
        if (current && current.id === item.id) {
          return { ...current, isStarred };
        }
        return current;
      });

      this.closeContextMenu();

      // If we are in "Starred" view and we just unstarred, we should likely remove it from view.
      // The service updates the main 'files' signal, but if we are in 'starred' mode, 
      // the list is filtered on the backend usually. 
      // If we want it to disappear, we rely on the service's local update.
      // Let's verify if 'filesList' computed updates.

      const currentPath = this.route.snapshot.url[0]?.path;
      if (currentPath === 'starred' && !isStarred) {
        // In Starred view, if we unstar, we want it gone.
        // The service updated the 'isStarred' property to false.
        // But the LIST is just the array of files.
        // We need to remove it from the array if we are in "starred" view.
        this.fileService.files.update(files => files.filter(f => f.id !== item.id));
      }
    });
  }

  downloadSelectedItem() {
    let item = this.selectedItem();
    if (!item) return;

    // Refresh item from the current list to ensure we have the latest lock status
    const itemId = item.id;
    const freshItem = this.fileService.files().find(f => f.id === itemId);
    if (freshItem) {
      item = freshItem;
    }

    if (item.type === 'folder') {
      this.fileService.downloadFolder(item);
    } else {
      const currentUser = this.authService.currentUser();

      const lockerId = String(item.lockedByUserId || '');
      const myId = String(currentUser?.id || '');




      // If already locked by someone else
      if (item.isLocked && lockerId !== myId) {
        if (this.authService.isAdmin()) {
          Swal.fire({
            title: 'File Locked',
            text: `This file is currently being edited by ${item.lockedByUserName} since ${formatDateTimeDdMmYyyy(item.lockedOn) || item.lockedOn}. As Admin, you can download a read-only copy.`,
            icon: 'warning',
            confirmButtonText: 'Download Read-Only'
          }).then((result) => {
            if (result.isConfirmed) {
              this.fileService.downloadFile(item);
            }
          });
        } else {
          this.showLockedAlert(item);
        }
        return;
      }

      // If already locked by ME, just download
      if (item.isLocked && lockerId === myId) {
        this.fileService.downloadFile(item);
        return;
      }

      // If NOT locked, ask the user
      Swal.fire({
        title: 'Are you working on this file?',
        text: "This will lock the file for other users. You can upload it again to replace and unlock it.",
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Yes, Lock & Download',
        cancelButtonText: 'No, Just Download',
        reverseButtons: true
      }).then((result) => {
        if (result.isConfirmed) {
          // Lock & Download
          this.fileService.lockFile(item.id).subscribe({
            next: () => {
              this.toast.show('File locked for editing', 'info');
              this.fileService.downloadFile(item);
              this.loadItems(this.fileService.currentFolderId());
            },
            error: (err) => {
              console.error(err);
              this.toast.show('Failed to lock file', 'error');
              // Fallback download?
              this.fileService.downloadFile(item);
            }
          });
        } else if (result.dismiss === Swal.DismissReason.cancel) {
          // Just Download
          this.fileService.downloadFile(item);
        }
      });
    }
    this.closeContextMenu();
  }

  // Inject Notification Service
  private notificationService = inject(NotificationService);

  private showLockedAlert(item: FileSystemItem) {
    Swal.fire({
      title: 'Access Denied',
      text: `This file is currently locked by ${item.lockedByUserName}. Only the locker or an Admin can download this file.`,
      icon: 'error',
      showCancelButton: false,
      showDenyButton: true,
      confirmButtonText: 'OK',
      denyButtonText: 'Notify me when unlocked',
      confirmButtonColor: '#3085d6',
      denyButtonColor: '#7066e0' // Purple for notify
    }).then((result) => {
      if (result.isDenied) {
        // Request Notification
        this.notificationService.requestUnlockNotification(item.id)?.subscribe({
          next: () => Swal.fire('Request Sent', 'You will be notified when this file is unlocked.', 'success'),
          error: (err) => Swal.fire('Error', err.error?.message || 'Failed to send request', 'error')
        });
      }
    });
  }

  unlockSelectedItem() {
    const item = this.selectedItem();
    if (!item) return;

    this.fileService.unlockFile(item.id).subscribe({
      next: () => {
        this.toast.show('File unlocked', 'success');
        this.loadItems(this.fileService.currentFolderId());
      },
      error: (err) => this.toast.show('Failed to unlock', 'error')
    });
    this.closeContextMenu();
  }
  openMoveDialog() {
    const item = this.selectedItem();
    if (!item) return;

    this.closeContextMenu();

    const dialogRef = this.dialog.open<string | null>(MoveDialogComponent, {
      data: {
        itemId: item.id,
        itemName: item.name,
        parentId: item.parentId
      }
    });

    dialogRef.closed.subscribe(targetFolderId => {
      if (targetFolderId !== undefined) { 
        this.fileService.moveItem(item.id, targetFolderId).subscribe({
          next: () => {
            this.toast.show('Item moved successfully', 'success');
            this.loadItems(this.fileService.currentFolderId());
          }
        });
      }
    });
  }

  renameSelectedItem() {
    const item = this.selectedItem();
    if (!item) return;

    this.renameModal.openWithValue(item.name);
    this.closeContextMenu();
  }

  onRenameConfirm(newName: string) {
    const item = this.selectedItem();
    if (!item || !newName || newName === item.name) return;

    this.fileService.updateItem(item.id, { name: newName }).subscribe({
      next: () => {
        this.toast.show('Renamed successfully', 'success');
        this.loadItems(this.fileService.currentFolderId());
      },
      error: (err) => console.error(err)
    });
  }

  restoreSelectedItem() {
    const item = this.selectedItem();
    if (!item) return;
    this.closeContextMenu();

    this.fileService.restoreFile(item.id).subscribe(() => {
      this.toast.show('File restored', 'success');
      this.loadItems(null, 'trash');
    });
  }

  deletePermanentSelectedItem() {
    const item = this.selectedItem();
    if (!item) return;
    this.closeContextMenu();

    Swal.fire({
      title: 'Delete Permanently?',
      text: "You won't be able to revert this!",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Yes, delete it!'
    }).then((result) => {
      if (result.isConfirmed) {
        this.fileService.deletePermanent(item.id).subscribe(() => {
          this.toast.show('File deleted permanently', 'success');
          this.loadItems(null, 'trash');
        });
      }
    });
  }

  deleteSelectedItem() {
    const item = this.selectedItem();
    if (!item) return;

    Swal.fire({
      title: 'Are you sure?',
      text: `You won't be able to revert this!`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Yes, delete it!'
    }).then((result) => {
      if (result.isConfirmed) {
        this.fileService.deleteItem(item.id).subscribe(() => {
          Swal.fire(
            'Deleted!',
            'Your file has been deleted.',
            'success'
          );
          this.closeContextMenu();
          this.loadItems(this.fileService.currentFolderId());
        });
      }
    });

    this.closeContextMenu();
  }

  ngOnInit() {
    combineLatest([this.route.url, this.route.params]).subscribe(([segments, params]) => {
      const path = segments[0]?.path;
      if (path === 'starred') {
        this.currentSection.set('starred');
        this.fileService.currentFolderId.set(null); // Clear folder context
        this.loadItems(null, 'starred');
      } else if (path === 'recent') {
        this.currentSection.set('recent');
        this.fileService.currentFolderId.set(null);
        this.loadItems(null, 'recent');
      } else if (path === 'trash') {
        this.currentSection.set('trash');
        this.fileService.currentFolderId.set(null);
        this.loadItems(null, 'trash');
      } else if (path === 'shared') {
        this.currentSection.set('shared');
        this.fileService.currentFolderId.set(null);
        this.loadItems(null, 'shared');
      } else {
        // Normal files view (path is 'files' or empty or folderId)
        // If route is 'files/:folderId', params['folderId'] will be set
        // If route is 'files', params['folderId'] will be undefined/null
        const folderId = params['folderId'] || null;

        // Handle '/files/shared' case where 'shared' is captured as folderId
        if (folderId === 'shared') {
          this.currentSection.set('shared');
          this.fileService.currentFolderId.set(null);
          this.breadcrumbs.set([]); // Clear breadcrumbs to show root "Shared with me"
          this.loadItems(null, 'shared');
        } else {
          this.currentSection.set('files');
          this.loadItems(folderId);
        }
      }
    });

    // Load users for sharing
    // Check if auth service method exists before calling, or assume fixed
    this.authService.getUsers().subscribe(users => this.users.set(users));
  }

  loadItems(folderId: string | null, filter?: string, append: boolean = false) {
    if (this.fileService.isLoading()) return;

    // this.isLoading.set(true); // Handled in Service
    // If not appending, reset page and clear files
    if (!append) {
      this.currentPage.set(1);
      this.hasMore.set(true);
      this.fileService.files.set([]); // Clear for skeleton
    }

    const page = this.currentPage();

    this.fileService.getItems(folderId, filter, page, this.pageSize).subscribe({
      next: (newItems) => {
        if (newItems.length < this.pageSize) {
          this.hasMore.set(false);
        }

        if (append) {
          this.fileService.files.update(current => [...current, ...newItems]);
        } else {
          this.fileService.files.set(newItems);
        }

        this.fileService.currentFolderId.set(folderId);
        if (!append) {
          this.loadBreadcrumbs(folderId);
        }
        // this.isLoading.set(false); // Handled in Service
      },
      error: (err) => {
        console.error('Failed to load items', err);
        // this.isLoading.set(false); // Handled in Service
      }
    });
  }

  onScroll(event: Event) {
    const target = event.target as HTMLElement;
    // Check if scrolled near bottom (e.g. within 100px)
    if (target.scrollHeight - target.scrollTop - target.clientHeight < 100) {
      if (this.hasMore() && !this.fileService.isLoading()) {
        this.currentPage.update(p => p + 1);

        // Determine current context to pass to loadItems
        if (this.fileService.isSearching()) {
          this.fileService.searchFiles(
            this.fileService.currentSearchQuery(),
            this.currentPage(),
            15,
            true
          ).subscribe({
            next: (items) => {
              if (items.length < 15) this.hasMore.set(false);
            },
            error: () => { }
          });
        } else if (this.currentSection() === 'files') {
          this.loadItems(this.fileService.currentFolderId(), undefined, true);
        } else {
          this.loadItems(null, this.currentSection(), true);
        }
      }
    }
  }

  loadBreadcrumbs(folderId: string | null) {
    this.fileService.getBreadcrumbs(folderId).subscribe(crumbs => {
      console.log('Received breadcrumbs from API:', crumbs);
      this.breadcrumbs.set(crumbs);
      console.log('Breadcrumbs signal updated:', this.breadcrumbs());
    });
  }

  navigateToFolder(folderId: string | null) {
    if (folderId) {
      this.router.navigate(['/files', folderId]);
    } else {
      // Fallback to root
      this.navigateRoot();
    }
  }

  navigateRoot() {
    if (this.breadcrumbRootLabel() === 'Shared with me') {
      this.router.navigate(['/files/shared']);
    } else {
      this.router.navigate(['/files']);
    }
  }

  onItemClick(item: FileSystemItem) {
    if (item.type === 'folder') {
      this.router.navigate(['/files', item.id]);
    } else {
      console.log('FileManager: Double click on file', item.name);
      // Open preview instead of direct download
      this.previewService.open(item);
    }
  }

  openPreview(item: FileSystemItem) {
    console.log('FileManager: Context menu preview for', item.name);
    this.previewService.open(item);
    this.closeContextMenu();
  }

  openVersionHistory() {
    const item = this.selectedItem();
    if (!item) return;
    this.closeContextMenu();

    const dialogRef = this.dialog.open(VersionHistoryDialogComponent, {
      minWidth: '300px',
      maxWidth: '600px',
      data: {
        fileId: item.id,
        fileName: item.name
      }
    });

    dialogRef.closed.subscribe(result => {
      if (result === true) { // success from dialog
        this.refreshCurrentFolder();
      }
    });
  }

  refreshCurrentFolder() {
    // Logic to refresh currently viewed folder
    const current = this.fileService.currentFolderId();
    this.loadItems(current);
  }

  openShareModal(item: FileSystemItem) {
    this.selectedItem.set(item);
    this.showShareModal.set(true);

    // Fetch existing shares
    this.fileService.getShareDetails(item.id).subscribe({
      next: (userIds) => {
        // Strings vs Numbers mismatch possible. API returns strings/numbers? 
        // PHP json_encode of INTs are numbers.
        // Set expects ID type matches user.id.
        const set = new Set(userIds.map(id => String(id)));
        this.selectedUserIds.set(set);
        this.originalSharedUserIds.set(new Set(set)); // Track original state
      },
      error: () => console.error('Failed to load share details')
    });
  }

  closeShareModal() {
    this.showShareModal.set(false);
    this.selectedItem.set(null);
    this.selectedUserIds.set(new Set());
  }

  toggleUserSelection(userId: string) {
    this.selectedUserIds.update(set => {
      const newSet = new Set(set);
      if (newSet.has(userId)) newSet.delete(userId);
      else newSet.add(userId);
      return newSet;
    });
  }

  confirmShare() {
    const item = this.selectedItem();
    if (!item) return;

    const currentIds = this.selectedUserIds();
    const originalIds = this.originalSharedUserIds();

    // Calculate additions
    const toAdd = Array.from(currentIds).filter(id => !originalIds.has(String(id)));
    // Calculate removals
    const toRemove = Array.from(originalIds).filter(id => !currentIds.has(String(id)));

    if (toAdd.length === 0 && toRemove.length === 0) {
      this.closeShareModal();
      return;
    }

    const totalOps = toAdd.length + toRemove.length;
    let completedOps = 0;
    let errors = 0;

    const checkComplete = () => {
      completedOps++;
      if (completedOps === totalOps) {
        if (errors === 0) {
          this.toast.show('Share settings updated successfully', 'success');
        } else {
          this.toast.show('Some updates failed', 'warning');
        }
        this.closeShareModal();
      }
    };

    // Process Additions
    toAdd.forEach(uid => {
      this.fileService.shareFileWithUser(String(item.id), String(uid)).subscribe({
        next: () => checkComplete(),
        error: (err) => {
          console.error('Share error', err);
          errors++;
          checkComplete();
        }
      });
    });

    // Process Removals
    toRemove.forEach(uid => {
      this.fileService.unshareFileWithUser(String(item.id), String(uid)).subscribe({
        next: () => checkComplete(),
        error: (err) => {
          console.error('Unshare error', err);
          errors++;
          checkComplete();
        }
      });
    });
  }

  isTrashView() {
    return this.currentSection() === 'trash';
  }

  isOwner(item: FileSystemItem): boolean {
    // robust comparison handling number vs string properties
    return String(item.ownerId) === String(this.authService.currentUser()?.id);
  }

  formatSize(bytes: number | undefined, isFolder = false): string {
    if (isFolder) return '-';
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  getIcon(type: string): string {
    switch (type) {
      case 'folder': return 'folder';
      case 'pdf': return 'file-text';
      case 'doc': return 'file-text';
      case 'sheet': return 'file-spreadsheet';
      case 'image': return 'image';
      default: return 'file';
    }
  }

  getIconColor(type: string): string {
    switch (type) {
      case 'pdf': return 'text-red-500';
      case 'doc': return 'text-blue-500';
      case 'sheet': return 'text-green-500';
      case 'image': return 'text-purple-500';
      case 'folder': return 'text-yellow-500';
      case 'video': return 'text-pink-500';
      case 'audio': return 'text-cyan-500';
      case 'code': return 'text-blue-400';
      default: return 'text-gray-500';
    }
  }
}
