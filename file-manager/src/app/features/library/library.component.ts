import { Component, OnInit, AfterViewInit, OnDestroy, ElementRef, ViewChild, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { IconsModule } from '../../core/modules/icons.module';
import { LibraryService } from '../../core/services/library.service';
import { LibraryItem, LibraryItemType, LibraryStats, LibraryFileAttachment } from '../../core/models/library.model';
import { PermissionService } from '../../core/services/permission.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import Swal from 'sweetalert2';

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [CommonModule, FormsModule, IconsModule],
  template: `
    <div class="p-4 md:p-6 space-y-6">
      <!-- Top Header -->
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <div class="p-2.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-xl border border-blue-100 dark:border-blue-800">
            <lucide-icon name="book-open" class="h-6 w-6"></lucide-icon>
          </div>
          <div>
            <h1 class="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Library & Knowledge Base</h1>
            <p class="text-sm text-gray-500 dark:text-gray-400">
              Shared repository for legal templates, judgments, Acts, reference images, and useful web links
            </p>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <!-- Add Resource Button (Visible only to authorized managers) -->
          <button *ngIf="permissionService.canManageLibrary()" 
                  (click)="openAddModal()" 
                  class="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-medium px-4 py-2.5 rounded-xl transition-all shadow-sm shadow-blue-500/20">
            <lucide-icon name="plus" class="h-4 w-4"></lucide-icon>
            <span>Add Resource</span>
          </button>
        </div>
      </div>

      <!-- Quick Stats Row -->
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div (click)="selectType('all')" 
             class="cursor-pointer bg-white dark:bg-gray-800 p-4 rounded-xl border transition-all hover:shadow-sm"
             [ngClass]="selectedType() === 'all' ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-gray-200 dark:border-gray-700'">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium text-gray-500 dark:text-gray-400">All Items</span>
            <div class="p-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-lg">
              <lucide-icon name="library" class="h-4 w-4"></lucide-icon>
            </div>
          </div>
          <div class="text-2xl font-bold text-gray-900 dark:text-white mt-2">{{ stats().total }}</div>
        </div>

        <div (click)="selectType('pdf')" 
             class="cursor-pointer bg-white dark:bg-gray-800 p-4 rounded-xl border transition-all hover:shadow-sm"
             [ngClass]="selectedType() === 'pdf' ? 'border-red-500 ring-2 ring-red-500/20' : 'border-gray-200 dark:border-gray-700'">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium text-gray-500 dark:text-gray-400">PDF Docs</span>
            <div class="p-1.5 bg-red-50 dark:bg-red-900/30 text-red-600 rounded-lg">
              <lucide-icon name="file-text" class="h-4 w-4"></lucide-icon>
            </div>
          </div>
          <div class="text-2xl font-bold text-gray-900 dark:text-white mt-2">{{ stats().pdf }}</div>
        </div>

        <div (click)="selectType('doc')" 
             class="cursor-pointer bg-white dark:bg-gray-800 p-4 rounded-xl border transition-all hover:shadow-sm"
             [ngClass]="selectedType() === 'doc' ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-gray-200 dark:border-gray-700'">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium text-gray-500 dark:text-gray-400">Office Docs</span>
            <div class="p-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 rounded-lg">
              <lucide-icon name="file" class="h-4 w-4"></lucide-icon>
            </div>
          </div>
          <div class="text-2xl font-bold text-gray-900 dark:text-white mt-2">{{ stats().doc }}</div>
        </div>

        <div (click)="selectType('image')" 
             class="cursor-pointer bg-white dark:bg-gray-800 p-4 rounded-xl border transition-all hover:shadow-sm"
             [ngClass]="selectedType() === 'image' ? 'border-purple-500 ring-2 ring-purple-500/20' : 'border-gray-200 dark:border-gray-700'">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium text-gray-500 dark:text-gray-400">Images</span>
            <div class="p-1.5 bg-purple-50 dark:bg-purple-900/30 text-purple-600 rounded-lg">
              <lucide-icon name="image" class="h-4 w-4"></lucide-icon>
            </div>
          </div>
          <div class="text-2xl font-bold text-gray-900 dark:text-white mt-2">{{ stats().image }}</div>
        </div>

        <div (click)="selectType('link')" 
             class="cursor-pointer bg-white dark:bg-gray-800 p-4 rounded-xl border transition-all hover:shadow-sm"
             [ngClass]="selectedType() === 'link' ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-gray-200 dark:border-gray-700'">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium text-gray-500 dark:text-gray-400">Web Links</span>
            <div class="p-1.5 bg-amber-50 dark:bg-amber-900/30 text-amber-600 rounded-lg">
              <lucide-icon name="globe" class="h-4 w-4"></lucide-icon>
            </div>
          </div>
          <div class="text-2xl font-bold text-gray-900 dark:text-white mt-2">{{ stats().link }}</div>
        </div>
      </div>

      <!-- Filters & Search Toolbar -->
      <div class="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-xs">
        
        <!-- Search Bar -->
        <div class="relative flex-1 max-w-md">
          <lucide-icon name="search" class="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"></lucide-icon>
          <input type="text" [ngModel]="searchQuery()" (ngModelChange)="onSearchInput($event)" 
                 placeholder="Search by title, tags, description, filename..." 
                 class="w-full pl-10 pr-9 py-2 text-sm bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white transition">
          <button *ngIf="searchQuery()" (click)="onSearchInput('')" 
                  class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5" 
                  title="Clear search">
            <lucide-icon name="x" class="h-3.5 w-3.5"></lucide-icon>
          </button>
        </div>

        <!-- Filter Controls -->
        <div class="flex items-center gap-2.5 flex-wrap">
          <!-- Category Filter -->
          <div class="relative">
            <select [ngModel]="selectedCategory()" (ngModelChange)="selectCategory($event)" 
                    class="text-xs font-medium bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer">
              <option value="all">All Categories</option>
              <option *ngFor="let cat of availableCategories()" [value]="cat">{{ cat }}</option>
            </select>
          </div>

          <!-- View Mode Toggle (Grid, Table, Timeline) -->
          <div class="flex items-center bg-gray-100 dark:bg-gray-900/70 p-1 rounded-xl border border-gray-200 dark:border-gray-700">
            <button (click)="setViewMode('grid')" 
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition text-xs font-semibold"
                    [ngClass]="viewMode === 'grid' ? 'bg-white dark:bg-gray-800 text-blue-600 shadow-xs' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'"
                    title="Grid View">
              <lucide-icon name="grid" class="h-3.5 w-3.5"></lucide-icon>
              <span>Grid</span>
            </button>
            <button (click)="setViewMode('table')" 
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition text-xs font-semibold"
                    [ngClass]="viewMode === 'table' ? 'bg-white dark:bg-gray-800 text-blue-600 shadow-xs' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'"
                    title="Table View">
              <lucide-icon name="list" class="h-3.5 w-3.5"></lucide-icon>
              <span>Table</span>
            </button>
            <button (click)="setViewMode('timeline')" 
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition text-xs font-semibold"
                    [ngClass]="viewMode === 'timeline' ? 'bg-white dark:bg-gray-800 text-blue-600 shadow-xs' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'"
                    title="Timeline View">
              <lucide-icon name="clock" class="h-3.5 w-3.5"></lucide-icon>
              <span>Timeline</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Loading State -->
      <div *ngIf="isLoading" class="flex items-center justify-center py-16">
        <div class="flex flex-col items-center gap-3">
          <lucide-icon name="loader-2" class="h-8 w-8 text-blue-600 animate-spin"></lucide-icon>
          <span class="text-sm font-medium text-gray-500">Loading library resources...</span>
        </div>
      </div>

      <!-- Empty State -->
      <div *ngIf="!isLoading && filteredItems().length === 0" 
           class="bg-white dark:bg-gray-800 rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 py-16 text-center px-4">
        <div class="max-w-md mx-auto space-y-3">
          <div class="p-3.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-2xl w-fit mx-auto">
            <lucide-icon name="book-open" class="h-8 w-8"></lucide-icon>
          </div>
          <h3 class="text-base font-bold text-gray-900 dark:text-white">No resources found</h3>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            {{ searchQuery() ? 'Try adjusting your search query or filters.' : 'The library is currently empty. Authorized users can upload documents or add web links.' }}
          </p>
          <button *ngIf="permissionService.canManageLibrary()" 
                  (click)="openAddModal()" 
                  class="mt-2 inline-flex items-center gap-2 text-xs font-semibold bg-blue-600 text-white px-4 py-2 rounded-xl hover:bg-blue-700 transition">
            <lucide-icon name="plus" class="h-3.5 w-3.5"></lucide-icon>
            <span>Upload First Resource</span>
          </button>
        </div>
      </div>

      <!-- 1. GRID CARDS VIEW -->
      <div *ngIf="!isLoading && filteredItems().length > 0 && viewMode === 'grid'" 
           class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        
        <div *ngFor="let item of displayedItems()" 
             class="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden flex flex-col justify-between hover:shadow-md transition-all group relative">
          
          <!-- Pinned Ribbon Badge -->
          <div *ngIf="item.isPinned" class="absolute top-2.5 right-2.5 z-10">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shadow-xs">
              <lucide-icon name="pin" class="h-2.5 w-2.5 fill-current"></lucide-icon>
              <span>PINNED</span>
            </span>
          </div>

          <div class="p-4 space-y-3 flex-1 flex flex-col">
            <!-- Header: Type Icon, Category & Multi-File Badge -->
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="p-2 rounded-xl flex items-center justify-center" [ngClass]="getTypeStyle(item.itemType).bg">
                  <lucide-icon [name]="getTypeStyle(item.itemType).icon" class="h-4 w-4" [ngClass]="getTypeStyle(item.itemType).text"></lucide-icon>
                </span>
                <span class="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md" [ngClass]="getTypeStyle(item.itemType).badge">
                  {{ item.itemType }}
                </span>
                <!-- Multi-files badge if > 1 file -->
                <span *ngIf="item.files && item.files.length > 1" 
                      class="text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 px-1.5 py-0.5 rounded-md flex items-center gap-1 border border-blue-200 dark:border-blue-800">
                  <lucide-icon name="paperclip" class="h-3 w-3"></lucide-icon>
                  {{ item.files.length }} FILES
                </span>
              </div>
              <span class="text-xs text-gray-500 dark:text-gray-400 font-medium truncate max-w-[120px] pr-8" [title]="item.category">
                {{ item.category }}
              </span>
            </div>

            <!-- Single Image Thumbnail Preview (if exactly 1 image) -->
            <div *ngIf="item.itemType === 'image' && item.filePath && (!item.files || item.files.length <= 1)" 
                 (click)="openPreview(item)"
                 class="h-36 rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-900 cursor-pointer relative group/img border border-gray-100 dark:border-gray-800">
              <img [src]="libraryService.getFileUrl(item.filePath)" [alt]="item.title" class="w-full h-full object-cover transition duration-300 group-hover/img:scale-105" />
              <div class="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 flex items-center justify-center transition text-white text-xs font-semibold gap-1">
                <lucide-icon name="eye" class="h-4 w-4"></lucide-icon>
                <span>Preview</span>
              </div>
            </div>

            <!-- Title & Description -->
            <div class="space-y-1">
              <h3 class="text-sm font-bold text-gray-900 dark:text-white line-clamp-2 leading-snug group-hover:text-blue-600 transition" [title]="item.title">
                {{ item.title }}
              </h3>
              <p *ngIf="item.description" class="text-xs text-gray-500 dark:text-gray-400 line-clamp-2">
                {{ item.description }}
              </p>
              <div *ngIf="item.externalUrl" class="text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1 font-mono truncate">
                <lucide-icon name="link" class="h-3 w-3 shrink-0"></lucide-icon>
                <span class="truncate">{{ item.externalUrl }}</span>
              </div>
            </div>

            <!-- Attached Files Box (When multiple files are bundled together in this item) -->
            <div *ngIf="item.files && item.files.length > 1" 
                 class="bg-gray-50 dark:bg-gray-900/60 rounded-xl p-2.5 border border-gray-200/80 dark:border-gray-700/80 space-y-1.5">
              <div class="text-[11px] font-bold text-gray-600 dark:text-gray-300 flex items-center justify-between">
                <span class="flex items-center gap-1">
                  <lucide-icon name="paperclip" class="h-3 w-3 text-blue-500"></lucide-icon>
                  Attached Files ({{ item.files.length }})
                </span>
                <span class="text-[10px] text-gray-400 font-mono">{{ formatFileSize(item.fileSize) }}</span>
              </div>
              <div class="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                <div *ngFor="let f of item.files; let idx = index" 
                     class="flex items-center justify-between p-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-700 transition text-xs">
                  <div class="flex items-center gap-1.5 truncate pr-2 min-w-0">
                    <span class="text-[10px] font-mono text-gray-400 w-3 shrink-0">{{ idx + 1 }}.</span>
                    <lucide-icon [name]="getFileIcon(f.fileExtension)" class="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400"></lucide-icon>
                    <span class="truncate font-medium text-gray-700 dark:text-gray-200 text-xs" [title]="f.fileName">{{ f.fileName }}</span>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button *ngIf="isViewable(f.fileExtension)" 
                            (click)="openPreviewAttachment(item, f)"
                            class="p-1 text-gray-500 hover:text-blue-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition" 
                            title="View {{ f.fileName }}">
                      <lucide-icon name="eye" class="h-3.5 w-3.5"></lucide-icon>
                    </button>
                    <button (click)="downloadAttachment(f)"
                            class="p-1 text-gray-500 hover:text-emerald-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition" 
                            title="Download {{ f.fileName }}">
                      <lucide-icon name="download" class="h-3.5 w-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Tags -->
            <div *ngIf="item.tags" class="flex flex-wrap gap-1 pt-1">
              <span *ngFor="let t of getTagsList(item.tags)" 
                    class="text-[10px] font-medium bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 px-1.5 py-0.5 rounded">
                #{{ t }}
              </span>
            </div>

            <!-- File Metadata / Details -->
            <div class="text-[11px] text-gray-400 dark:text-gray-500 flex items-center justify-between pt-1 border-t border-gray-100 dark:border-gray-800 mt-auto">
              <span>{{ item.uploadedByName || 'Admin' }}</span>
              <span *ngIf="item.fileSize">{{ formatFileSize(item.fileSize) }}</span>
              <span *ngIf="!item.fileSize && item.createdAt">{{ item.createdAt | date:'dd/MM/yyyy' }}</span>
            </div>
          </div>

          <!-- Bottom Action Buttons -->
          <div class="px-4 py-3 bg-gray-50/80 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between">
            <div class="flex items-center gap-1">
              <!-- Web Link Action -->
              <button *ngIf="item.itemType === 'link'" 
                      (click)="openLink(item.externalUrl)" 
                      class="flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 px-2.5 py-1.5 rounded-lg transition"
                      title="Open Web Resource">
                <lucide-icon name="external-link" class="h-3.5 w-3.5"></lucide-icon>
                <span>Visit Link</span>
              </button>

              <!-- Multi-Files Actions: View Files + Download All -->
              <ng-container *ngIf="item.files && item.files.length > 1">
                <button (click)="openPreview(item)" 
                        class="flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 px-2.5 py-1.5 rounded-lg transition"
                        title="View Attached Files">
                  <lucide-icon name="eye" class="h-3.5 w-3.5"></lucide-icon>
                  <span>View Files ({{ item.files.length }})</span>
                </button>
                <button (click)="downloadAllFiles(item)" 
                        class="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-200/60 dark:hover:bg-gray-700 rounded-lg transition"
                        title="Download All {{ item.files.length }} Files">
                  <lucide-icon name="download" class="h-4 w-4"></lucide-icon>
                </button>
              </ng-container>

              <!-- Single File PDF View -->
              <button *ngIf="(!item.files || item.files.length <= 1) && item.itemType === 'pdf'" 
                      (click)="openPreview(item)" 
                      class="flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/30 px-2.5 py-1.5 rounded-lg transition"
                      title="View PDF">
                <lucide-icon name="eye" class="h-3.5 w-3.5"></lucide-icon>
                <span>View PDF</span>
              </button>

              <!-- Single File Image View -->
              <button *ngIf="(!item.files || item.files.length <= 1) && item.itemType === 'image'" 
                      (click)="openPreview(item)" 
                      class="flex items-center gap-1 text-xs font-semibold text-purple-600 hover:text-purple-700 hover:bg-purple-50 dark:hover:bg-purple-900/30 px-2.5 py-1.5 rounded-lg transition"
                      title="View Image">
                <lucide-icon name="eye" class="h-3.5 w-3.5"></lucide-icon>
                <span>View</span>
              </button>

              <!-- Single File Download -->
              <button *ngIf="(!item.files || item.files.length <= 1) && item.filePath" 
                      (click)="downloadFile(item)" 
                      class="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-gray-200/60 dark:hover:bg-gray-700 rounded-lg transition"
                      title="Download File">
                <lucide-icon name="download" class="h-4 w-4"></lucide-icon>
              </button>

              <!-- Copy Link -->
              <button *ngIf="item.itemType === 'link' && item.externalUrl" 
                      (click)="copyToClipboard(item.externalUrl)" 
                      class="p-1.5 text-gray-600 hover:text-amber-600 hover:bg-gray-200/60 dark:hover:bg-gray-700 rounded-lg transition"
                      title="Copy URL Link">
                <lucide-icon name="copy" class="h-4 w-4"></lucide-icon>
              </button>
            </div>

            <!-- Management Tools (For managers only) -->
            <div *ngIf="permissionService.canManageLibrary()" class="flex items-center gap-0.5">
              <button (click)="togglePin(item)" 
                      [title]="item.isPinned ? 'Unpin Resource' : 'Pin to Top'"
                      class="p-1.5 rounded-lg transition"
                      [ngClass]="item.isPinned ? 'text-amber-600 hover:bg-amber-50' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'">
                <lucide-icon name="pin" class="h-3.5 w-3.5" [ngClass]="{ 'fill-current': item.isPinned }"></lucide-icon>
              </button>
              <button (click)="openEditModal(item)" 
                      title="Edit Resource"
                      class="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition">
                <lucide-icon name="edit" class="h-3.5 w-3.5"></lucide-icon>
              </button>
              <button (click)="deleteItem(item)" 
                      title="Delete Resource"
                      class="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition">
                <lucide-icon name="trash-2" class="h-3.5 w-3.5"></lucide-icon>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. TABLE LIST VIEW -->
      <div *ngIf="!isLoading && filteredItems().length > 0 && viewMode === 'table'" 
           class="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-xs">
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="bg-gray-50/75 dark:bg-gray-900/40 text-xs font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700 uppercase tracking-wider">
              <tr>
                <th class="px-5 py-3.5 w-10"></th>
                <th class="px-5 py-3.5">Title & Resource</th>
                <th class="px-5 py-3.5">Category</th>
                <th class="px-5 py-3.5">Type</th>
                <th class="px-5 py-3.5">Size / Link</th>
                <th class="px-5 py-3.5">Uploaded By</th>
                <th class="px-5 py-3.5">Date</th>
                <th class="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
              <tr *ngFor="let item of displayedItems()" class="hover:bg-gray-50/80 dark:hover:bg-gray-700/40 transition">
                <td class="px-5 py-3.5 text-center">
                  <lucide-icon *ngIf="item.isPinned" name="pin" class="h-3.5 w-3.5 text-amber-500 fill-current inline"></lucide-icon>
                </td>
                <td class="px-5 py-3.5">
                  <div class="flex items-center gap-2">
                    <span class="font-bold text-gray-900 dark:text-white">{{ item.title }}</span>
                    <span *ngIf="item.files && item.files.length > 1" 
                          class="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800">
                      <lucide-icon name="paperclip" class="h-2.5 w-2.5"></lucide-icon>
                      {{ item.files.length }} files
                    </span>
                  </div>
                  <div *ngIf="item.description" class="text-xs text-gray-400 truncate max-w-sm">{{ item.description }}</div>
                  
                  <!-- If multiple files, display small clickable file pills -->
                  <div *ngIf="item.files && item.files.length > 1" class="flex flex-wrap gap-1 mt-1.5">
                    <span *ngFor="let f of item.files; let fIdx = index" 
                          (click)="openPreviewAttachment(item, f)"
                          class="inline-flex items-center gap-1 text-[11px] font-medium bg-gray-100 dark:bg-gray-700/70 hover:bg-blue-50 dark:hover:bg-blue-900/40 text-gray-700 dark:text-gray-200 hover:text-blue-600 px-2 py-0.5 rounded-lg border border-gray-200 dark:border-gray-600 cursor-pointer transition"
                          [title]="'Click to view ' + f.fileName">
                      <lucide-icon [name]="getFileIcon(f.fileExtension)" class="h-3 w-3 text-blue-500"></lucide-icon>
                      <span class="max-w-[120px] truncate">{{ f.fileName }}</span>
                    </span>
                  </div>

                  <div *ngIf="item.tags" class="flex gap-1 mt-1">
                    <span *ngFor="let t of getTagsList(item.tags).slice(0, 3)" class="text-[10px] bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-1 py-0.2 rounded">
                      #{{ t }}
                    </span>
                  </div>
                </td>
                <td class="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300 font-medium">
                  {{ item.category }}
                </td>
                <td class="px-5 py-3.5">
                  <span class="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md inline-block" [ngClass]="getTypeStyle(item.itemType).badge">
                    {{ item.itemType }}
                  </span>
                </td>
                <td class="px-5 py-3.5 text-xs text-gray-500 font-mono">
                  <span *ngIf="item.fileSize">{{ formatFileSize(item.fileSize) }}</span>
                  <a *ngIf="item.externalUrl" [href]="item.externalUrl" target="_blank" class="text-blue-600 hover:underline flex items-center gap-1 max-w-[150px] truncate">
                    <lucide-icon name="external-link" class="h-3 w-3 shrink-0"></lucide-icon>
                    <span class="truncate">{{ item.externalUrl }}</span>
                  </a>
                </td>
                <td class="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                  {{ item.uploadedByName || 'Admin' }}
                </td>
                <td class="px-5 py-3.5 text-xs text-gray-500 whitespace-nowrap">
                  {{ item.createdAt | date:'dd/MM/yyyy' }}
                </td>
                <td class="px-5 py-3.5 text-right whitespace-nowrap">
                  <div class="flex items-center justify-end gap-1">
                    <button *ngIf="item.itemType === 'link'" (click)="openLink(item.externalUrl)" class="p-1.5 text-blue-600 hover:bg-blue-50 rounded" title="Open Link">
                      <lucide-icon name="external-link" class="h-4 w-4"></lucide-icon>
                    </button>
                    <button *ngIf="item.filePath || (item.files && item.files.length > 0)" (click)="openPreview(item)" class="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded" title="Preview">
                      <lucide-icon name="eye" class="h-4 w-4"></lucide-icon>
                    </button>
                    <button *ngIf="item.filePath || (item.files && item.files.length > 0)" (click)="downloadAllFiles(item)" class="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded" title="Download">
                      <lucide-icon name="download" class="h-4 w-4"></lucide-icon>
                    </button>
                    <button *ngIf="permissionService.canManageLibrary()" (click)="togglePin(item)" class="p-1.5 text-amber-600 hover:bg-amber-50 rounded" title="Pin / Unpin">
                      <lucide-icon name="pin" class="h-4 w-4" [ngClass]="{ 'fill-current': item.isPinned }"></lucide-icon>
                    </button>
                    <button *ngIf="permissionService.canManageLibrary()" (click)="openEditModal(item)" class="p-1.5 text-blue-600 hover:bg-blue-50 rounded" title="Edit">
                      <lucide-icon name="edit" class="h-4 w-4"></lucide-icon>
                    </button>
                    <button *ngIf="permissionService.canManageLibrary()" (click)="deleteItem(item)" class="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Delete">
                      <lucide-icon name="trash-2" class="h-4 w-4"></lucide-icon>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 3. TIMELINE VIEW (Matching app theme colors: Light / Dark mode compatible) -->
      <div *ngIf="!isLoading && filteredItems().length > 0 && viewMode === 'timeline'" 
           class="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 sm:p-8 md:p-10 shadow-xs relative">
        
        <!-- Timeline Header Toolbar -->
        <div class="flex items-center justify-between pb-5 mb-8 border-b border-gray-100 dark:border-gray-700">
          <div class="flex items-center gap-3">
            <div class="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-800">
              <lucide-icon name="clock" class="h-4 w-4"></lucide-icon>
            </div>
            <div>
              <h3 class="text-base font-bold text-gray-900 dark:text-white tracking-tight">Timeline History</h3>
              <p class="text-xs text-gray-500 dark:text-gray-400">Chronological flow of library documents, judgments, web links & updates</p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <!-- Sort Order Button -->
            <button (click)="toggleTimelineSortOrder()" 
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-50 dark:bg-gray-900/70 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 text-xs font-semibold transition"
                    [title]="timelineSortOrder() === 'desc' ? 'Showing Newest to Oldest (Descending)' : 'Showing Oldest to Newest (Ascending)'">
              <lucide-icon name="arrow-up-down" class="h-3.5 w-3.5 text-blue-600 dark:text-blue-400"></lucide-icon>
              <span>{{ timelineSortOrder() === 'desc' ? 'Newest First (Desc)' : 'Oldest First (Asc)' }}</span>
            </button>
          </div>
        </div>

        <!-- Timeline Items List -->
        <div class="space-y-0">
          <div *ngFor="let item of displayedItems(); let isLast = last" 
               class="flex items-start gap-3 sm:gap-6 md:gap-8 group">
            
            <!-- Left Date Pill Column -->
            <div class="w-28 sm:w-36 md:w-44 shrink-0 flex flex-col items-end pt-0.5">
              <div class="inline-flex items-center justify-center bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 font-extrabold text-[10px] sm:text-xs tracking-wider uppercase px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-xl shadow-xs border border-gray-200 dark:border-gray-700 select-none text-center">
                {{ formatTimelineDate(item.createdAt).monthYear }}
              </div>
              <span *ngIf="item.createdAt" class="text-[10px] text-gray-400 dark:text-gray-500 font-mono mt-1.5 pr-0.5">
                {{ item.createdAt | date:'dd/MM/yyyy' }}
              </span>
            </div>

            <!-- Center Spine (Vertical connecting line & circular bullet node) -->
            <div class="relative flex flex-col items-center self-stretch shrink-0">
              <!-- Bullet Node: Blue core with ring -->
              <div class="w-3.5 h-3.5 rounded-full bg-blue-600 ring-4 ring-blue-100 dark:ring-blue-900/50 border-2 border-white dark:border-gray-800 z-10 mt-1.5 transition-transform duration-200 group-hover:scale-125 shadow-xs"></div>
              <!-- Continuous Vertical Spine -->
              <div *ngIf="!isLast" class="w-[2px] bg-gray-200 dark:bg-gray-700 grow my-1"></div>
            </div>

            <!-- Right Content Area -->
            <div class="flex-1 pb-10 space-y-2.5">
              <!-- Title & Badges & Actions Row -->
              <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div class="space-y-1">
                  <!-- Category & Badges -->
                  <div class="flex items-center gap-2 flex-wrap">
                    <!-- Pinned Ribbon Badge -->
                    <span *ngIf="item.isPinned" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shadow-xs">
                      <lucide-icon name="pin" class="h-2.5 w-2.5 fill-current"></lucide-icon>
                      <span>PINNED</span>
                    </span>

                    <!-- Type Badge -->
                    <span class="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md" [ngClass]="getTypeStyle(item.itemType).badge">
                      {{ item.itemType }}
                    </span>

                    <!-- Category -->
                    <span class="text-xs text-gray-500 dark:text-gray-400 font-medium">
                      {{ item.category }}
                    </span>

                    <!-- Multiple Files Pill -->
                    <span *ngIf="item.files && item.files.length > 1" 
                          class="text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                      <lucide-icon name="paperclip" class="h-2.5 w-2.5"></lucide-icon>
                      {{ item.files.length }} files
                    </span>
                  </div>

                  <!-- Title -->
                  <h3 (click)="openPreview(item)" 
                      class="text-base sm:text-lg font-bold text-gray-900 dark:text-white tracking-tight leading-snug hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
                      [title]="item.title">
                    {{ item.title }}
                  </h3>
                </div>

                <!-- Quick Action Buttons on right -->
                <div class="flex items-center gap-0.5 shrink-0 bg-gray-50 dark:bg-gray-900/70 p-1 rounded-xl border border-gray-200 dark:border-gray-700">
                  <button *ngIf="item.filePath || (item.files && item.files.length > 0)" 
                          (click)="openPreview(item)" 
                          class="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Preview Resource">
                    <lucide-icon name="eye" class="h-4 w-4"></lucide-icon>
                  </button>
                  <button *ngIf="item.itemType === 'link'" 
                          (click)="openLink(item.externalUrl)" 
                          class="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Open Link">
                    <lucide-icon name="external-link" class="h-4 w-4"></lucide-icon>
                  </button>
                  <button *ngIf="item.itemType === 'link' && item.externalUrl" 
                          (click)="copyToClipboard(item.externalUrl)" 
                          class="p-1.5 text-gray-500 hover:text-amber-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Copy Link">
                    <lucide-icon name="copy" class="h-4 w-4"></lucide-icon>
                  </button>
                  <button *ngIf="item.filePath || (item.files && item.files.length > 0)" 
                          (click)="downloadAllFiles(item)" 
                          class="p-1.5 text-gray-500 hover:text-emerald-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Download">
                    <lucide-icon name="download" class="h-4 w-4"></lucide-icon>
                  </button>
                  <button *ngIf="permissionService.canManageLibrary()" 
                          (click)="togglePin(item)" 
                          class="p-1.5 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          [ngClass]="item.isPinned ? 'text-amber-600' : 'text-gray-400 hover:text-gray-600'" 
                          title="Pin / Unpin">
                    <lucide-icon name="pin" class="h-4 w-4" [ngClass]="{ 'fill-current': item.isPinned }"></lucide-icon>
                  </button>
                  <button *ngIf="permissionService.canManageLibrary()" 
                          (click)="openEditModal(item)" 
                          class="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Edit">
                    <lucide-icon name="edit" class="h-4 w-4"></lucide-icon>
                  </button>
                  <button *ngIf="permissionService.canManageLibrary()" 
                          (click)="deleteItem(item)" 
                          class="p-1.5 text-gray-500 hover:text-red-600 hover:bg-white dark:hover:bg-gray-800 rounded-lg transition" 
                          title="Delete">
                    <lucide-icon name="trash-2" class="h-4 w-4"></lucide-icon>
                  </button>
                </div>
              </div>

              <!-- Description Text -->
              <p *ngIf="item.description" class="text-sm text-gray-600 dark:text-gray-300 leading-relaxed max-w-3xl">
                {{ item.description }}
              </p>

              <!-- External URL Bar if Web Link -->
              <div *ngIf="item.externalUrl" class="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400 font-mono bg-blue-50/70 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/60 px-3 py-1.5 rounded-xl w-fit max-w-full">
                <lucide-icon name="link" class="h-3.5 w-3.5 shrink-0"></lucide-icon>
                <a [href]="item.externalUrl" target="_blank" class="hover:underline truncate">{{ item.externalUrl }}</a>
              </div>

              <!-- Thumbnail Preview if Image -->
              <div *ngIf="item.itemType === 'image' && item.filePath && (!item.files || item.files.length <= 1)" 
                   (click)="openPreview(item)" 
                   class="mt-2 w-56 h-36 rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 cursor-pointer group/img relative">
                <img [src]="libraryService.getFileUrl(item.filePath)" [alt]="item.title" class="w-full h-full object-cover group-hover/img:scale-105 transition duration-300" />
                <div class="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 flex items-center justify-center text-xs font-semibold text-white transition gap-1">
                  <lucide-icon name="eye" class="h-4 w-4"></lucide-icon>
                  <span>Preview</span>
                </div>
              </div>

              <!-- Attached Files Pills if Multiple -->
              <div *ngIf="item.files && item.files.length > 1" class="flex flex-wrap gap-1.5 mt-2">
                <button *ngFor="let f of item.files" 
                        (click)="openPreviewAttachment(item, f)" 
                        class="inline-flex items-center gap-1.5 text-xs bg-gray-50 dark:bg-gray-900/60 hover:bg-blue-50 dark:hover:bg-blue-900/30 text-gray-700 dark:text-gray-200 hover:text-blue-600 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 transition">
                  <lucide-icon [name]="getFileIcon(f.fileExtension)" class="h-3.5 w-3.5 text-blue-600 dark:text-blue-400"></lucide-icon>
                  <span class="max-w-[150px] truncate">{{ f.fileName }}</span>
                  <span *ngIf="f.fileSize" class="text-[10px] text-gray-400 dark:text-gray-500 font-mono">({{ formatFileSize(f.fileSize) }})</span>
                </button>
              </div>

              <!-- Footer: Added by, File size, Tags -->
              <div class="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 pt-2.5 border-t border-gray-100 dark:border-gray-700/60">
                <div class="flex items-center gap-2">
                  <span>Added by <strong class="text-gray-700 dark:text-gray-300 font-semibold">{{ item.uploadedByName || 'Admin' }}</strong></span>
                  <span *ngIf="item.fileSize">• {{ formatFileSize(item.fileSize) }}</span>
                </div>
                <div *ngIf="item.tags" class="flex flex-wrap gap-1">
                  <span *ngFor="let t of getTagsList(item.tags).slice(0, 4)" class="text-[10px] bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-600">
                    #{{ t }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Lazy Loading Sentinel & Infinite Scroll Indicator -->
      <div #scrollSentinel *ngIf="!isLoading && filteredItems().length > 0" class="py-6 flex flex-col items-center justify-center gap-2">
        <div *ngIf="hasMoreItems()" class="flex items-center gap-2.5 px-4 py-2 bg-white dark:bg-gray-800 rounded-full border border-gray-200 dark:border-gray-700 shadow-xs text-xs font-semibold text-blue-600 dark:text-blue-400 animate-pulse">
          <lucide-icon name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
          <span>Loading more items (Showing {{ displayedItems().length }} of {{ filteredItems().length }})...</span>
        </div>
        <div *ngIf="!hasMoreItems() && filteredItems().length > 10" class="text-xs text-gray-400 dark:text-gray-500 font-medium py-1">
          <span>All {{ filteredItems().length }} resources loaded</span>
        </div>
      </div>

      <!-- ADD RESOURCE MODAL -->
      <div *ngIf="isAddModalOpen" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
        <div class="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 flex flex-col max-h-[90vh]">
          
          <!-- Modal Header -->
          <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <div class="p-2 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-xl">
                <lucide-icon name="plus" class="h-5 w-5"></lucide-icon>
              </div>
              <div>
                <h2 class="text-base font-bold text-gray-900 dark:text-white">Add to Library</h2>
                <p class="text-xs text-gray-500">Upload multiple files into 1 resource or save web links</p>
              </div>
            </div>
            <button (click)="closeAddModal()" class="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg">
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <!-- Tabs (File Upload vs Web Link) -->
          <div class="flex border-b border-gray-100 dark:border-gray-700 px-6 bg-gray-50/50 dark:bg-gray-900/30">
            <button (click)="addTab = 'file'" 
                    class="py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2"
                    [ngClass]="addTab === 'file' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'">
              <lucide-icon name="upload-cloud" class="h-4 w-4"></lucide-icon>
              <span>Upload Document / Image</span>
            </button>
            <button (click)="addTab = 'link'" 
                    class="py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2"
                    [ngClass]="addTab === 'link' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'">
              <lucide-icon name="link" class="h-4 w-4"></lucide-icon>
              <span>Web / Portal Link</span>
            </button>
          </div>

          <!-- Modal Body Form -->
          <div class="p-6 overflow-y-auto space-y-4">
            
            <!-- Tab A: Multiple File Upload Section -->
            <div *ngIf="addTab === 'file'" class="space-y-3">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
                Select Files * (PDF, Word, Excel, Images - Select one or multiple)
              </label>

              <!-- Drag & Drop / File Picker Area -->
              <div class="border-2 border-dashed border-gray-300 dark:border-gray-700 hover:border-blue-500 rounded-2xl p-4 text-center cursor-pointer transition relative bg-gray-50/50 dark:bg-gray-900/30">
                <input type="file" multiple (change)="onFilesPicked($event)" 
                       class="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10" />
                <div class="space-y-1.5 pointer-events-none">
                  <div class="p-2.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-xl w-fit mx-auto">
                    <lucide-icon name="upload-cloud" class="h-6 w-6"></lucide-icon>
                  </div>
                  <div class="text-xs font-semibold text-gray-700 dark:text-gray-200">
                    Click or drag & drop files here to upload
                  </div>
                  <div class="text-[11px] text-gray-400">
                    Supports multiple files (PDF, Word, Excel, Images). All files will be kept together in 1 unified resource.
                  </div>
                </div>
              </div>

              <!-- Selected Files List -->
              <div *ngIf="selectedUploadFiles.length > 0" class="space-y-1.5 pt-1">
                <div class="text-xs font-bold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                  <span>Selected Files ({{ selectedUploadFiles.length }})</span>
                  <span class="text-[11px] font-mono text-gray-500">{{ formatFileSize(getTotalSelectedFilesSize()) }}</span>
                </div>
                <div class="max-h-36 overflow-y-auto space-y-1 pr-1 border border-gray-200 dark:border-gray-700 rounded-xl p-2 bg-gray-50 dark:bg-gray-900/40">
                  <div *ngFor="let f of selectedUploadFiles; let idx = index" 
                       class="flex items-center justify-between p-1.5 bg-white dark:bg-gray-800 rounded-lg border border-gray-100 dark:border-gray-700 text-xs">
                    <div class="flex items-center gap-2 truncate pr-2">
                      <span class="text-gray-400 font-mono text-[10px] w-3">{{ idx + 1 }}.</span>
                      <lucide-icon [name]="getFileIcon(f.name.split('.').pop())" class="h-3.5 w-3.5 text-blue-600 shrink-0"></lucide-icon>
                      <span class="truncate font-medium text-gray-800 dark:text-gray-200">{{ f.name }}</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <span class="text-[10px] text-gray-400 font-mono">{{ formatFileSize(f.size) }}</span>
                      <button type="button" (click)="removeSelectedFile(idx)" 
                              class="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 transition" title="Remove">
                        <lucide-icon name="x" class="h-3 w-3"></lucide-icon>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Tab B: Web Link Section -->
            <div *ngIf="addTab === 'link'" class="space-y-1">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Web Resource URL *</label>
              <div class="relative">
                <lucide-icon name="globe" class="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"></lucide-icon>
                <input type="url" [(ngModel)]="newLinkData.externalUrl" 
                       placeholder="https://gujarathighcourt.nic.in" 
                       class="w-full pl-10 pr-4 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white font-mono">
              </div>
              <p class="text-[11px] text-gray-400">Direct portal link to official High Court, GST portal, MCA, Income Tax, etc.</p>
            </div>

            <!-- Common Metadata Fields -->
            <div>
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                {{ selectedUploadFiles.length > 1 ? 'Resource Title * (Groups all selected files)' : 'Title / Resource Name *' }}
              </label>
              <input type="text" [(ngModel)]="newCommonData.title" 
                     [placeholder]="selectedUploadFiles.length > 1 ? 'e.g. PaySlipRegister (Bundles all files)' : 'e.g. Gujarat High Court Rules & Notifications'" 
                     class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
              <p *ngIf="selectedUploadFiles.length > 1" class="text-[11px] text-blue-600 dark:text-blue-400 mt-1 flex items-center gap-1 font-medium">
                <lucide-icon name="check-circle" class="h-3 w-3"></lucide-icon>
                All {{ selectedUploadFiles.length }} files will be bundled together into this single library resource.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Category</label>
                <input type="text" [(ngModel)]="newCommonData.category" 
                       list="categoriesDataList"
                       placeholder="e.g. Legal Templates & Drafts" 
                       class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
                <datalist id="categoriesDataList">
                  <option value="Legal Templates & Drafts">
                  <option value="Court Rules & Judgments">
                  <option value="Government Portals & Links">
                  <option value="Statutes, Acts & Rules">
                  <option value="Client Reference Documents">
                  <option value="General / Miscellaneous">
                </datalist>
              </div>

              <div>
                <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Tags (Comma-separated)</label>
                <input type="text" [(ngModel)]="newCommonData.tags" 
                       placeholder="e.g. RCM, HighCourt, Tax, GST" 
                       class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
              </div>
            </div>

            <div>
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Description / Notes</label>
              <textarea [(ngModel)]="newCommonData.description" rows="3" 
                        placeholder="Key highlights, purpose, or usage instructions..." 
                        class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white"></textarea>
            </div>
          </div>

          <!-- Modal Footer -->
          <div class="px-6 py-4 bg-gray-50 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700 flex justify-end gap-2.5">
            <button type="button" (click)="closeAddModal()" 
                    class="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition">
              Cancel
            </button>
            <button type="button" (click)="saveNewResource()" [disabled]="isSubmitting"
                    class="px-5 py-2 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition flex items-center gap-2 disabled:opacity-50 shadow-sm">
              <lucide-icon *ngIf="isSubmitting" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
              <span>{{ isSubmitting ? 'Uploading...' : (addTab === 'file' && selectedUploadFiles.length > 1 ? 'Upload ' + selectedUploadFiles.length + ' Files in 1 Resource' : 'Save to Library') }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- EDIT RESOURCE MODAL -->
      <div *ngIf="isEditModalOpen" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
        <div class="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 flex flex-col">
          
          <div class="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <div class="p-2 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-xl">
                <lucide-icon name="edit" class="h-5 w-5"></lucide-icon>
              </div>
              <div>
                <h2 class="text-base font-bold text-gray-900 dark:text-white">Edit Resource Details</h2>
                <p class="text-xs text-gray-500">Update title, category, description, and metadata</p>
              </div>
            </div>
            <button (click)="closeEditModal()" class="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg">
              <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
            </button>
          </div>

          <div class="p-6 space-y-4" *ngIf="editingItem">
            <div>
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Title *</label>
              <input type="text" [(ngModel)]="editingItem.title" 
                     class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
            </div>

            <div *ngIf="editingItem.itemType === 'link'">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Web Link URL *</label>
              <input type="url" [(ngModel)]="editingItem.externalUrl" 
                     class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-gray-900 dark:text-white">
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Category</label>
                <input type="text" [(ngModel)]="editingItem.category" 
                       class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Tags</label>
                <input type="text" [(ngModel)]="editingItem.tags" 
                       class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white">
              </div>
            </div>

            <div>
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">Description / Notes</label>
              <textarea [(ngModel)]="editingItem.description" rows="3" 
                        class="w-full px-3.5 py-2 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-white"></textarea>
            </div>
          </div>

          <div class="px-6 py-4 bg-gray-50 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700 flex justify-end gap-2.5">
            <button type="button" (click)="closeEditModal()" 
                    class="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition">
              Cancel
            </button>
            <button type="button" (click)="saveEditResource()" [disabled]="isSubmitting"
                    class="px-5 py-2 text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition flex items-center gap-2">
              <lucide-icon *ngIf="isSubmitting" name="loader-2" class="h-4 w-4 animate-spin"></lucide-icon>
              <span>{{ isSubmitting ? 'Updating...' : 'Update Resource' }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- IN-APP PREVIEW MODAL (SUPPORTING MULTIPLE ATTACHED FILES & SINGLE FILES) -->
      <div *ngIf="previewItem" class="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-200">
        <div class="bg-white dark:bg-gray-900 rounded-3xl w-full max-w-4xl h-[85vh] overflow-hidden shadow-2xl flex flex-col border border-gray-800">
          
          <!-- Modal Top Header -->
          <div class="px-6 py-3.5 bg-gray-900 text-white flex items-center justify-between border-b border-gray-800">
            <div class="flex items-center gap-2.5 truncate pr-4">
              <span class="p-1.5 bg-gray-800 rounded-lg">
                <lucide-icon [name]="getTypeStyle(previewItem.itemType).icon" class="h-4 w-4"></lucide-icon>
              </span>
              <div class="truncate">
                <span class="font-bold text-sm truncate block">{{ previewItem.title }}</span>
                <span *ngIf="activePreviewFile && previewItem.files && previewItem.files.length > 1" class="text-xs text-gray-400 font-normal">
                  Viewing: {{ activePreviewFile.fileName }}
                </span>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <a *ngIf="activePreviewFile" 
                 [href]="libraryService.getFileUrl(activePreviewFile.filePath)" 
                 target="_blank" 
                 class="px-3 py-1.5 text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg flex items-center gap-1.5 transition"
                 title="Open in new browser tab">
                <lucide-icon name="external-link" class="h-3.5 w-3.5"></lucide-icon>
                <span>Open in Tab</span>
              </a>
              <button *ngIf="activePreviewFile" (click)="downloadAttachment(activePreviewFile)" 
                      class="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center gap-1.5 transition">
                <lucide-icon name="download" class="h-3.5 w-3.5"></lucide-icon>
                <span>Download</span>
              </button>
              <button *ngIf="previewItem.files && previewItem.files.length > 1" (click)="downloadAllFiles(previewItem)" 
                      class="px-3 py-1.5 text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg flex items-center gap-1.5 transition"
                      title="Download all attached files">
                <lucide-icon name="layers" class="h-3.5 w-3.5"></lucide-icon>
                <span>Download All ({{ previewItem.files.length }})</span>
              </button>
              <button (click)="previewItem = null" class="text-gray-400 hover:text-white p-1 rounded-lg">
                <lucide-icon name="x" class="h-5 w-5"></lucide-icon>
              </button>
            </div>
          </div>

          <!-- Multiple Files Switcher Tabs (When > 1 file attached) -->
          <div *ngIf="previewItem.files && previewItem.files.length > 1" 
               class="flex items-center gap-2 px-6 py-2.5 bg-gray-900/90 border-b border-gray-800 overflow-x-auto">
            <span class="text-xs font-semibold text-gray-400 shrink-0 flex items-center gap-1">
              <lucide-icon name="paperclip" class="h-3 w-3 text-blue-400"></lucide-icon>
              Files ({{ previewItem.files.length }}):
            </span>
            <button *ngFor="let f of previewItem.files; let fIdx = index" 
                    (click)="setActiveFile(f)" 
                    [ngClass]="activePreviewFile?.filePath === f.filePath ? 'bg-blue-600 text-white font-bold shadow' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'" 
                    class="px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer">
              <lucide-icon [name]="getFileIcon(f.fileExtension)" class="h-3.5 w-3.5"></lucide-icon>
              <span class="truncate max-w-[160px]">{{ f.fileName }}</span>
              <span *ngIf="f.fileSize" class="text-[10px] opacity-75">({{ formatFileSize(f.fileSize) }})</span>
            </button>
          </div>

          <!-- Preview Content -->
          <div class="flex-1 bg-gray-950 p-2 flex items-center justify-center overflow-auto relative">
            <!-- Active Image Preview -->
            <img *ngIf="isActiveFileImage() && activePreviewFile?.filePath" 
                 [src]="libraryService.getFileUrl(activePreviewFile?.filePath)" 
                 [alt]="activePreviewFile?.fileName" 
                 class="max-w-full max-h-full object-contain rounded-xl shadow-lg" />

            <!-- Active PDF Viewer (Sanitized SafeResourceUrl) -->
            <div *ngIf="isActiveFilePdf() && activePreviewFile?.filePath" class="w-full h-full flex flex-col items-center justify-center relative">
              <iframe *ngIf="safePreviewUrl" 
                      [src]="safePreviewUrl" 
                      tabindex="-1"
                      class="w-full h-full rounded-xl border-none bg-white shadow-inner"
                      title="PDF Preview">
              </iframe>
              <div class="absolute bottom-3 right-3 z-10 flex items-center gap-2 bg-gray-900/90 backdrop-blur-sm px-3 py-1.5 rounded-xl border border-gray-700 shadow-lg">
                <a [href]="libraryService.getFileUrl(activePreviewFile?.filePath)" target="_blank" 
                   class="text-xs font-medium text-white hover:text-blue-400 flex items-center gap-1.5 transition">
                  <lucide-icon name="external-link" class="h-3.5 w-3.5"></lucide-icon>
                  <span>Open in New Tab</span>
                </a>
              </div>
            </div>

            <!-- Non-Viewable Office Doc Placeholder -->
            <div *ngIf="!isActiveFilePdf() && !isActiveFileImage() && activePreviewFile" 
                 class="text-center p-8 space-y-3 bg-gray-900/80 rounded-2xl border border-gray-800 max-w-sm">
              <lucide-icon [name]="getFileIcon(activePreviewFile.fileExtension)" class="h-12 w-12 text-blue-400 mx-auto"></lucide-icon>
              <div class="text-white font-bold text-sm">{{ activePreviewFile.fileName }}</div>
              <div class="text-xs text-gray-400">
                Direct in-browser preview is not supported for {{ (activePreviewFile.fileExtension || 'office') | uppercase }} files.
              </div>
              <button (click)="downloadAttachment(activePreviewFile)" 
                      class="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2 transition">
                <lucide-icon name="download" class="h-3.5 w-3.5"></lucide-icon>
                <span>Download to View</span>
              </button>
            </div>
          </div>
        </div>
      </div>

    </div>
  `
})
export class LibraryComponent implements OnInit {
  libraryService = inject(LibraryService);
  permissionService = inject(PermissionService);
  authService = inject(AuthService);
  toast = inject(ToastService);
  sanitizer = inject(DomSanitizer);

  items = signal<LibraryItem[]>([]);
  stats = signal<LibraryStats>({ total: 0, pdf: 0, doc: 0, image: 0, link: 0 });
  availableCategories = signal<string[]>([]);

  selectedType = signal<string>('all');
  selectedCategory = signal<string>('all');
  searchQuery = signal<string>('');
  viewMode: 'grid' | 'table' | 'timeline' = 'timeline';
  timelineSortOrder = signal<'desc' | 'asc'>('desc'); // DESCENDING by default!
  isLoading = false;

  // Lazy loading & pagination
  displayLimit = signal<number>(10);
  isLoadingMore = signal<boolean>(false);

  @ViewChild('scrollSentinel') sentinelRef?: ElementRef;
  private observer?: IntersectionObserver;
  private mainScrollListener?: () => void;

  // Add Modal State
  isAddModalOpen = false;
  addTab: 'file' | 'link' = 'file';
  selectedUploadFiles: File[] = [];
  newLinkData = { externalUrl: '' };
  newCommonData = {
    title: '',
    category: 'Legal Templates & Drafts',
    tags: '',
    description: ''
  };
  isSubmitting = false;

  // Edit Modal State
  isEditModalOpen = false;
  editingItem: LibraryItem | null = null;

  // Preview Modal
  previewItem: LibraryItem | null = null;
  activePreviewFile: LibraryFileAttachment | null = null;
  safePreviewUrl: SafeResourceUrl | null = null;

  filteredItems = computed(() => {
    let list = this.items();
    const type = this.selectedType();
    const cat = this.selectedCategory();
    const q = this.searchQuery().trim().toLowerCase();

    // 1. Filter by Item Type
    if (type && type !== 'all') {
      list = list.filter(i => (i.itemType || '').toLowerCase() === type.toLowerCase());
    }

    // 2. Filter by Category
    if (cat && cat !== 'all') {
      list = list.filter(i => (i.category || '').trim().toLowerCase() === cat.trim().toLowerCase());
    }

    // 3. Filter by Search Query
    if (q) {
      list = list.filter(i => 
        (i.title && i.title.toLowerCase().includes(q)) ||
        (i.description && i.description.toLowerCase().includes(q)) ||
        (i.category && i.category.toLowerCase().includes(q)) ||
        (i.tags && i.tags.toLowerCase().includes(q)) ||
        (i.fileName && i.fileName.toLowerCase().includes(q)) ||
        (i.externalUrl && i.externalUrl.toLowerCase().includes(q)) ||
        (i.uploadedByName && i.uploadedByName.toLowerCase().includes(q)) ||
        (i.files && i.files.some(f => f.fileName && f.fileName.toLowerCase().includes(q)))
      );
    }

    // 4. Sort in Descending order by default (pinned items first, then newest CreatedAt)
    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) {
        return a.isPinned ? -1 : 1;
      }
      const timeA = a.createdAt ? new Date(a.createdAt.replace(' ', 'T')).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt.replace(' ', 'T')).getTime() : 0;
      return this.timelineSortOrder() === 'asc' ? (timeA - timeB) : (timeB - timeA);
    });
  });

  // Displayed items sliced for lazy loading / infinite scrolling
  displayedItems = computed(() => {
    return this.filteredItems().slice(0, this.displayLimit());
  });

  hasMoreItems = computed(() => {
    return this.displayedItems().length < this.filteredItems().length;
  });

  ngOnInit() {
    const savedMode = localStorage.getItem('library_view_mode') as 'grid' | 'table' | 'timeline';
    if (savedMode && ['grid', 'table', 'timeline'].includes(savedMode)) {
      this.viewMode = savedMode;
    }
    this.loadResources();
  }

  ngAfterViewInit() {
    this.initScrollObservers();
  }

  ngOnDestroy() {
    this.observer?.disconnect();
    if (this.mainScrollListener) {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        mainEl.removeEventListener('scroll', this.mainScrollListener);
      }
    }
  }

  private initScrollObservers() {
    // 1. IntersectionObserver on bottom sentinel
    if (typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver((entries) => {
        if (entries[0] && entries[0].isIntersecting) {
          this.loadMore();
        }
      }, { rootMargin: '300px' });

      if (this.sentinelRef?.nativeElement) {
        this.observer.observe(this.sentinelRef.nativeElement);
      }
    }

    // 2. Continuous scroll listener on <main> container
    const mainEl = document.querySelector('main');
    if (mainEl) {
      this.mainScrollListener = () => {
        const remaining = mainEl.scrollHeight - mainEl.scrollTop - mainEl.clientHeight;
        if (remaining < 350) {
          this.loadMore();
        }
      };
      mainEl.addEventListener('scroll', this.mainScrollListener, { passive: true });
    }
  }

  loadMore() {
    if (this.hasMoreItems() && !this.isLoadingMore()) {
      this.isLoadingMore.set(true);
      setTimeout(() => {
        this.displayLimit.update(limit => limit + 10);
        this.isLoadingMore.set(false);
      }, 250);
    }
  }

  selectType(type: string) {
    this.selectedType.set(type);
    this.displayLimit.set(10);
  }

  selectCategory(cat: string) {
    this.selectedCategory.set(cat);
    this.displayLimit.set(10);
  }

  onSearchInput(val: string) {
    this.searchQuery.set(val || '');
    this.displayLimit.set(10);
  }

  setViewMode(mode: 'grid' | 'table' | 'timeline') {
    this.viewMode = mode;
    this.displayLimit.set(10);
    try {
      localStorage.setItem('library_view_mode', mode);
    } catch (e) {}
  }

  toggleTimelineSortOrder() {
    this.timelineSortOrder.update(order => order === 'asc' ? 'desc' : 'asc');
    this.displayLimit.set(10);
  }

  formatTimelineDate(dateStr?: string): { monthYear: string; fullDate: string } {
    if (!dateStr) return { monthYear: 'RECENT', fullDate: '' };
    const cleanStr = dateStr.replace(' ', 'T');
    const d = new Date(cleanStr);
    if (isNaN(d.getTime())) return { monthYear: 'RECENT', fullDate: dateStr };
    
    const month = d.toLocaleString('en-US', { month: 'long' }).toUpperCase();
    const year = d.getFullYear();
    const day = String(d.getDate()).padStart(2, '0');
    const monNum = String(d.getMonth() + 1).padStart(2, '0');
    return {
      monthYear: `${month}, ${year}`,
      fullDate: `${day}/${monNum}/${year}`
    };
  }

  loadResources() {
    this.isLoading = true;
    this.libraryService.getItems().subscribe({
      next: (res) => {
        this.isLoading = false;
        if (res && res.status === 'success') {
          this.items.set(res.data || []);
          this.stats.set(res.stats || { total: 0, pdf: 0, doc: 0, image: 0, link: 0 });
          this.availableCategories.set(res.categories || []);
          this.displayLimit.set(10);
        }
      },
      error: (err) => {
        this.isLoading = false;
        console.error('Failed to load library resources:', err);
        this.toast.show('Failed to load library resources', 'error');
      }
    });
  }

  onFilterChange() {
    this.loadResources();
  }

  onSearchChange() {
    // Local filter is applied via computed
  }

  getTypeStyle(type: LibraryItemType): { bg: string; text: string; badge: string; icon: string } {
    switch (type) {
      case 'pdf':
        return {
          bg: 'bg-red-50 dark:bg-red-900/30',
          text: 'text-red-600 dark:text-red-400',
          badge: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300 border border-red-200 dark:border-red-800',
          icon: 'file-text'
        };
      case 'doc':
        return {
          bg: 'bg-indigo-50 dark:bg-indigo-900/30',
          text: 'text-indigo-600 dark:text-indigo-400',
          badge: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800',
          icon: 'file'
        };
      case 'image':
        return {
          bg: 'bg-purple-50 dark:bg-purple-900/30',
          text: 'text-purple-600 dark:text-purple-400',
          badge: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800',
          icon: 'image'
        };
      case 'link':
        return {
          bg: 'bg-amber-50 dark:bg-amber-900/30',
          text: 'text-amber-600 dark:text-amber-400',
          badge: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800',
          icon: 'globe'
        };
      default:
        return {
          bg: 'bg-gray-50 dark:bg-gray-900/30',
          text: 'text-gray-600 dark:text-gray-400',
          badge: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
          icon: 'file'
        };
    }
  }

  getFileIcon(ext?: string): string {
    if (!ext) return 'file';
    const e = ext.toLowerCase();
    if (e === 'pdf') return 'file-text';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(e)) return 'image';
    if (['xls', 'xlsx', 'csv'].includes(e)) return 'file-spreadsheet';
    return 'file';
  }

  isViewable(ext?: string): boolean {
    if (!ext) return false;
    const e = ext.toLowerCase();
    return e === 'pdf' || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(e);
  }

  isActiveFilePdf(): boolean {
    if (!this.activePreviewFile) return false;
    const ext = (this.activePreviewFile.fileExtension || '').toLowerCase();
    return ext === 'pdf' || this.activePreviewFile.itemType === 'pdf';
  }

  isActiveFileImage(): boolean {
    if (!this.activePreviewFile) return false;
    const ext = (this.activePreviewFile.fileExtension || '').toLowerCase();
    return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext) || this.activePreviewFile.itemType === 'image';
  }

  formatFileSize(bytes?: number): string {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  getTagsList(tags?: string): string[] {
    if (!tags) return [];
    return tags.split(',').map(t => t.trim()).filter(Boolean);
  }

  openLink(url?: string) {
    if (!url) return;
    const cleanUrl = url.startsWith('http') ? url : `https://${url}`;
    window.open(cleanUrl, '_blank', 'noopener,noreferrer');
  }

  copyToClipboard(url?: string) {
    if (!url) return;
    navigator.clipboard.writeText(url).then(() => {
      this.toast.show('Resource link copied to clipboard!', 'success');
    }).catch(() => {
      this.toast.show('Failed to copy link', 'error');
    });
  }

  downloadFile(item: LibraryItem) {
    if (!item.filePath) return;
    const url = this.libraryService.getFileUrl(item.filePath);
    const link = document.createElement('a');
    link.href = url;
    link.download = item.fileName || item.title || 'download';
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  downloadAttachment(file: LibraryFileAttachment) {
    if (!file.filePath) return;
    const url = this.libraryService.getFileUrl(file.filePath);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.fileName || 'download';
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  downloadAllFiles(item: LibraryItem) {
    if (item.files && item.files.length > 0) {
      item.files.forEach((f, idx) => {
        setTimeout(() => this.downloadAttachment(f), idx * 250);
      });
      this.toast.show(`Downloading ${item.files.length} file(s)...`, 'info');
    } else if (item.filePath) {
      this.downloadFile(item);
    }
  }

  updateSafePreviewUrl() {
    if (this.activePreviewFile?.filePath) {
      const rawUrl = this.libraryService.getFileUrl(this.activePreviewFile.filePath);
      if (this.isActiveFilePdf()) {
        this.safePreviewUrl = this.sanitizer.bypassSecurityTrustResourceUrl(`${rawUrl}#toolbar=1&navpanes=0&view=FitH`);
      } else {
        this.safePreviewUrl = this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl);
      }
    } else {
      this.safePreviewUrl = null;
    }
  }

  setActiveFile(f: LibraryFileAttachment) {
    this.activePreviewFile = f;
    this.updateSafePreviewUrl();
  }

  openPreview(item: LibraryItem, targetFile?: LibraryFileAttachment) {
    if (item.itemType === 'link') {
      this.openLink(item.externalUrl);
      return;
    }
    this.previewItem = item;
    if (targetFile) {
      this.activePreviewFile = targetFile;
    } else if (item.files && item.files.length > 0) {
      this.activePreviewFile = item.files[0];
    } else {
      this.activePreviewFile = {
        fileName: item.fileName || item.title,
        filePath: item.filePath || '',
        fileSize: item.fileSize,
        fileExtension: item.fileExtension,
        itemType: item.itemType
      };
    }
    window.scrollTo(0, 0);
    this.updateSafePreviewUrl();
  }

  openPreviewAttachment(item: LibraryItem, file: LibraryFileAttachment) {
    this.openPreview(item, file);
  }

  // Management Methods
  openAddModal() {
    this.addTab = 'file';
    this.selectedUploadFiles = [];
    this.newLinkData = { externalUrl: '' };
    this.newCommonData = {
      title: '',
      category: 'Legal Templates & Drafts',
      tags: '',
      description: ''
    };
    this.isAddModalOpen = true;
  }

  closeAddModal() {
    this.isAddModalOpen = false;
    this.selectedUploadFiles = [];
  }

  onFilesPicked(event: any) {
    const files: FileList = event.target.files;
    if (files && files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!this.selectedUploadFiles.some(existing => existing.name === f.name && existing.size === f.size)) {
          this.selectedUploadFiles.push(f);
        }
      }
      if (!this.newCommonData.title && this.selectedUploadFiles.length > 0) {
        const file = this.selectedUploadFiles[0];
        const nameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
        this.newCommonData.title = nameWithoutExt.replace(/[-_]/g, ' ');
      }
    }
    event.target.value = '';
  }

  removeSelectedFile(index: number) {
    this.selectedUploadFiles.splice(index, 1);
    if (this.selectedUploadFiles.length === 0) {
      this.newCommonData.title = '';
    } else if (!this.newCommonData.title) {
      const file = this.selectedUploadFiles[0];
      const nameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
      this.newCommonData.title = nameWithoutExt.replace(/[-_]/g, ' ');
    }
  }

  getTotalSelectedFilesSize(): number {
    return this.selectedUploadFiles.reduce((acc, f) => acc + f.size, 0);
  }

  saveNewResource() {
    const currentUser = this.authService.currentUser();
    const userId = currentUser?.id ? Number(currentUser.id) : undefined;
    const userName = currentUser?.name || 'Admin';

    if (this.addTab === 'file') {
      if (this.selectedUploadFiles.length === 0) {
        this.toast.show('Please select at least one file to upload', 'error');
        return;
      }
      if (!this.newCommonData.title.trim()) {
        this.toast.show('Please provide a title for the resource', 'error');
        return;
      }

      this.isSubmitting = true;
      const formData = new FormData();
      this.selectedUploadFiles.forEach(f => {
        formData.append('files[]', f, f.name);
      });
      formData.append('title', this.newCommonData.title.trim());
      formData.append('category', this.newCommonData.category.trim());
      formData.append('tags', this.newCommonData.tags.trim());
      formData.append('description', this.newCommonData.description.trim());
      if (userId) formData.append('userId', userId.toString());
      if (userName) formData.append('userName', userName);

      this.libraryService.uploadFile(formData).subscribe({
        next: (res) => {
          this.isSubmitting = false;
          const count = this.selectedUploadFiles.length;
          this.toast.show(`${count} file(s) saved in 1 unified library resource!`, 'success');
          this.closeAddModal();
          this.loadResources();
        },
        error: (err) => {
          this.isSubmitting = false;
          const msg = err.error?.message || 'Failed to upload resource';
          this.toast.show(msg, 'error');
        }
      });
    } else {
      // Link Tab
      if (!this.newCommonData.title.trim()) {
        this.toast.show('Please provide a title for the link', 'error');
        return;
      }
      if (!this.newLinkData.externalUrl.trim()) {
        this.toast.show('Please enter a valid web link URL', 'error');
        return;
      }
      this.isSubmitting = true;
      this.libraryService.addLink({
        title: this.newCommonData.title.trim(),
        externalUrl: this.newLinkData.externalUrl.trim(),
        category: this.newCommonData.category.trim(),
        tags: this.newCommonData.tags.trim(),
        description: this.newCommonData.description.trim(),
        userId,
        userName
      }).subscribe({
        next: () => {
          this.isSubmitting = false;
          this.toast.show('Web resource link added successfully!', 'success');
          this.closeAddModal();
          this.loadResources();
        },
        error: (err) => {
          this.isSubmitting = false;
          const msg = err.error?.message || 'Failed to add web link';
          this.toast.show(msg, 'error');
        }
      });
    }
  }

  openEditModal(item: LibraryItem) {
    this.editingItem = { ...item };
    this.isEditModalOpen = true;
  }

  closeEditModal() {
    this.isEditModalOpen = false;
    this.editingItem = null;
  }

  saveEditResource() {
    if (!this.editingItem || !this.editingItem.title.trim()) {
      this.toast.show('Please enter a valid title', 'error');
      return;
    }
    this.isSubmitting = true;
    this.libraryService.updateItem({
      id: this.editingItem.id,
      title: this.editingItem.title.trim(),
      category: this.editingItem.category?.trim(),
      tags: this.editingItem.tags?.trim(),
      description: this.editingItem.description?.trim(),
      externalUrl: this.editingItem.externalUrl?.trim()
    }).subscribe({
      next: () => {
        this.isSubmitting = false;
        this.toast.show('Library resource updated successfully!', 'success');
        this.closeEditModal();
        this.loadResources();
      },
      error: (err) => {
        this.isSubmitting = false;
        const msg = err.error?.message || 'Failed to update resource';
        this.toast.show(msg, 'error');
      }
    });
  }

  deleteItem(item: LibraryItem) {
    Swal.fire({
      title: 'Delete Resource?',
      text: `Are you sure you want to delete "${item.title}"?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Yes, delete it!'
    }).then((result) => {
      if (result.isConfirmed) {
        this.libraryService.deleteItem(item.id).subscribe({
          next: () => {
            this.toast.show('Resource deleted from library', 'success');
            this.loadResources();
          },
          error: (err) => {
            const msg = err.error?.message || 'Failed to delete resource';
            this.toast.show(msg, 'error');
          }
        });
      }
    });
  }

  togglePin(item: LibraryItem) {
    this.libraryService.togglePin(item.id).subscribe({
      next: (res) => {
        item.isPinned = res.isPinned;
        this.toast.show(res.message || 'Pin status updated', 'success');
        this.loadResources();
      },
      error: () => {
        this.toast.show('Failed to toggle pin', 'error');
      }
    });
  }
}
