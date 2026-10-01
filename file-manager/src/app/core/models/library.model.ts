export type LibraryItemType = 'pdf' | 'doc' | 'image' | 'link';

export interface LibraryFileAttachment {
    fileName: string;
    filePath: string;
    fileSize?: number;
    fileExtension?: string;
    itemType?: LibraryItemType;
}

export interface LibraryItem {
    id: number;
    title: string;
    description?: string;
    itemType: LibraryItemType;
    category: string;
    filePath?: string;
    fileName?: string;
    fileSize?: number;
    fileExtension?: string;
    files?: LibraryFileAttachment[];
    filesCount?: number;
    externalUrl?: string;
    tags?: string;
    isPinned: boolean;
    uploadedByUserId?: number;
    uploadedByName?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface LibraryStats {
    total: number;
    pdf: number;
    doc: number;
    image: number;
    link: number;
}

export interface LibraryListResponse {
    status: string;
    stats: LibraryStats;
    categories: string[];
    data: LibraryItem[];
}
