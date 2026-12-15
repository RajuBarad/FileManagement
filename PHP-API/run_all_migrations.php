<?php
include_once 'config/db.php';

header("Content-Type: application/json; charset=UTF-8");

$queries = [
    // 1. Hierarchy & Auth Columns
    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ParentUserId' AND Object_ID = Object_ID(N'Users'))
    BEGIN
        ALTER TABLE Users ADD ParentUserId NVARCHAR(36) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'FullName' AND Object_ID = Object_ID(N'Users'))
    BEGIN
        ALTER TABLE Users ADD FullName NVARCHAR(150) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'AuthToken' AND Object_ID = Object_ID(N'Users'))
    BEGIN
        ALTER TABLE Users ADD AuthToken NVARCHAR(255) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE Name = N'ParentTaskId' AND Object_ID = Object_ID(N'Tasks'))
    BEGIN
        ALTER TABLE Tasks ADD ParentTaskId NVARCHAR(36) NULL;
    END",

    // 2. File Columns
    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'FileSize')
    BEGIN
        ALTER TABLE Files ADD FileSize BIGINT NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'IsLocked')
    BEGIN
        ALTER TABLE Files ADD IsLocked BIT DEFAULT 0;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'LockedByUserId')
    BEGIN
        ALTER TABLE Files ADD LockedByUserId INT NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'LockedOn')
    BEGIN
        ALTER TABLE Files ADD LockedOn DATETIME NULL;
    END",

    // 3. BoardSections Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[dbo].[BoardSections]') AND type in (N'U'))
    BEGIN
        CREATE TABLE BoardSections (
            Id NVARCHAR(100) PRIMARY KEY,
            Name NVARCHAR(100) NOT NULL,
            Color NVARCHAR(50) NOT NULL DEFAULT 'indigo',
            IsCustom BIT NOT NULL DEFAULT 0,
            IsCompletedSection BIT NOT NULL DEFAULT 0,
            SortOrder INT NOT NULL DEFAULT 0
        );
    END",

    "IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Pending')
    BEGIN
        INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Pending', 'To Do', 'gray', 0, 0, 1);
    END",
    "IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'In Progress')
    BEGIN
        INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('In Progress', 'In Progress', 'blue', 0, 0, 2);
    END",
    "IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Review')
    BEGIN
        INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Review', 'Review', 'purple', 0, 0, 3);
    END",
    "IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Done')
    BEGIN
        INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Done', 'Done', 'green', 0, 1, 4);
    END",

    // 4. Tasks Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Tasks]') AND type in (N'U'))
    BEGIN
        CREATE TABLE Tasks (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            Title NVARCHAR(255) NOT NULL,
            Description NVARCHAR(MAX) NULL,
            Priority NVARCHAR(50) DEFAULT 'Medium',
            DueDate DATETIME NULL,
            CreatedByUserId INT NOT NULL,
            AssignedToUserId INT NULL,
            Status NVARCHAR(50) DEFAULT 'Pending',
            ParentTaskId NVARCHAR(36) NULL,
            CreatedAt DATETIME DEFAULT GETDATE(),
            FOREIGN KEY (CreatedByUserId) REFERENCES Users(Id)
        );
    END",

    // 5. TaskAssignments Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[TaskAssignments]') AND type in (N'U'))
    BEGIN
        CREATE TABLE TaskAssignments (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            TaskId INT NOT NULL,
            UserId INT NOT NULL,
            AssignedAt DATETIME DEFAULT GETDATE(),
            FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
            FOREIGN KEY (UserId) REFERENCES Users(Id)
        );
    END",

    // 6. StarredFiles Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[StarredFiles]') AND type in (N'U'))
    BEGIN
        CREATE TABLE StarredFiles (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            FileId UNIQUEIDENTIFIER NOT NULL,
            UserId INT NOT NULL,
            StarredAt DATETIME DEFAULT GETDATE(),
            FOREIGN KEY (FileId) REFERENCES Files(Id) ON DELETE CASCADE,
            FOREIGN KEY (UserId) REFERENCES Users(Id)
        );
    END",

    // 7. Notifications Table & Web Push Tables
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Notifications]') AND type in (N'U'))
    BEGIN
        CREATE TABLE Notifications (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            UserId INT NOT NULL,
            Title NVARCHAR(255) NOT NULL,
            Message NVARCHAR(MAX) NOT NULL,
            Type NVARCHAR(50) NOT NULL,
            ReferenceId INT NULL,
            RelatedId UNIQUEIDENTIFIER NULL,
            ActionUrl NVARCHAR(500) NULL,
            CreatedByUserId INT NULL,
            IsRead BIT DEFAULT 0,
            CreatedAt DATETIME DEFAULT GETDATE(),
            FOREIGN KEY (UserId) REFERENCES Users(Id)
        );
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'RelatedId')
    BEGIN
        ALTER TABLE Notifications ADD RelatedId UNIQUEIDENTIFIER NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'ActionUrl')
    BEGIN
        ALTER TABLE Notifications ADD ActionUrl NVARCHAR(500) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'CreatedByUserId')
    BEGIN
        ALTER TABLE Notifications ADD CreatedByUserId INT NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSubscriptions]') AND type in (N'U'))
    BEGIN
        CREATE TABLE PushSubscriptions (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            UserId INT NOT NULL,
            Endpoint NVARCHAR(1000) NOT NULL,
            EndpointHash VARCHAR(64) NOT NULL,
            P256dh NVARCHAR(255) NOT NULL,
            Auth NVARCHAR(255) NOT NULL,
            ContentEncoding NVARCHAR(30) DEFAULT 'aes128gcm',
            UserAgent NVARCHAR(300) NULL,
            DeviceLabel NVARCHAR(120) NULL,
            IsActive BIT DEFAULT 1,
            CreatedAt DATETIME DEFAULT GETDATE(),
            LastUsedAt DATETIME NULL,
            LastError NVARCHAR(500) NULL,
            FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE,
            CONSTRAINT UQ_PushSub_User_Endpoint UNIQUE (UserId, EndpointHash)
        );
        CREATE INDEX IX_PushSubscriptions_UserId ON PushSubscriptions (UserId);
    END",

    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSettings]') AND type in (N'U'))
    BEGIN
        CREATE TABLE PushSettings (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            SettingKey NVARCHAR(100) NOT NULL UNIQUE,
            SettingValue NVARCHAR(MAX) NOT NULL,
            UpdatedAt DATETIME DEFAULT GETDATE()
        );
    END",

    // 8. UserActivityLogs Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[UserActivityLogs]') AND type in (N'U'))
    BEGIN
        CREATE TABLE UserActivityLogs (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            UserId INT NULL,
            UserName NVARCHAR(100) NULL,
            UserRole NVARCHAR(50) NULL,
            Module NVARCHAR(50) NOT NULL,
            Action NVARCHAR(100) NOT NULL,
            EntityName NVARCHAR(255) NULL,
            EntityId NVARCHAR(100) NULL,
            Details NVARCHAR(MAX) NULL,
            IpAddress NVARCHAR(50) NULL,
            CreatedAt DATETIME DEFAULT GETDATE()
        );
    END",

    // 9. UserPermissions Table
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[UserPermissions]') AND type in (N'U'))
    BEGIN
        CREATE TABLE UserPermissions (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            UserId INT NOT NULL,
            ModuleKey NVARCHAR(50) NOT NULL,
            CanView BIT NOT NULL DEFAULT 0,
            CanAdd BIT NOT NULL DEFAULT 0,
            CanUpdate BIT NOT NULL DEFAULT 0,
            CanDelete BIT NOT NULL DEFAULT 0,
            CreatedAt DATETIME DEFAULT GETDATE(),
            UpdatedAt DATETIME DEFAULT GETDATE(),
            CONSTRAINT FK_UserPermissions_User FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE,
            CONSTRAINT UQ_User_Module UNIQUE (UserId, ModuleKey)
        );
        CREATE INDEX IX_UserPermissions_UserId ON UserPermissions (UserId);
        CREATE INDEX IX_UserPermissions_ModuleKey ON UserPermissions (ModuleKey);
    END",

    // 10. UserPermissions Operations Column
    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[UserPermissions]') AND name = 'Operations')
    BEGIN
        ALTER TABLE UserPermissions ADD Operations NVARCHAR(MAX) NULL DEFAULT '{}';
    END",

    // 11. Add ClientId column to Applications
    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Applications]') AND name = 'ClientId')
    BEGIN
        ALTER TABLE Applications ADD ClientId INT NULL;
        ALTER TABLE Applications ADD CONSTRAINT FK_Applications_Client FOREIGN KEY (ClientId) REFERENCES Clients(Id);
    END",

    // 12. Invoices Table & Columns
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Invoices]') AND type in (N'U'))
    BEGIN
        CREATE TABLE Invoices (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            InvoiceNo NVARCHAR(100) NOT NULL UNIQUE,
            InvoiceDate DATE NOT NULL,
            ClientId INT NULL,
            ClientName NVARCHAR(255) NOT NULL,
            ClientAddress NVARCHAR(MAX) NULL,
            PanNo NVARCHAR(50) NULL,
            Gstin NVARCHAR(100) NULL,
            ParticularsTitle NVARCHAR(255) DEFAULT 'Bill for Professional Services',
            Matter NVARCHAR(255) NULL,
            PaymentType NVARCHAR(100) NULL,
            ProfessionalFees DECIMAL(18,2) DEFAULT 0,
            OutOfPocketExpenses DECIMAL(18,2) DEFAULT 0,
            ExpensesNote NVARCHAR(MAX) NULL,
            FeeItems NVARCHAR(MAX) NULL,
            ExpenseItems NVARCHAR(MAX) NULL,
            TotalAmount DECIMAL(18,2) DEFAULT 0,
            AmountInWords NVARCHAR(255) NULL,
            BankName NVARCHAR(255) DEFAULT 'Bank of India, Bedipara Br., Rajkot',
            AccountName NVARCHAR(255) DEFAULT 'Bharat Vasoya & Associates',
            AccountNo NVARCHAR(100) DEFAULT '310820110000514',
            IfscCode NVARCHAR(50) DEFAULT 'BKID0003108',
            FirmPan NVARCHAR(50) DEFAULT 'AAHFB3723C',
            Jurisdiction NVARCHAR(100) DEFAULT 'Rajkot City',
            Status NVARCHAR(50) DEFAULT 'Pending',
            Remarks NVARCHAR(MAX) NULL,
            CreatedAt DATETIME DEFAULT GETDATE(),
            UpdatedAt DATETIME DEFAULT GETDATE()
        );
        CREATE INDEX IX_Invoices_InvoiceNo ON Invoices(InvoiceNo);
        CREATE INDEX IX_Invoices_ClientId ON Invoices(ClientId);
        CREATE INDEX IX_Invoices_InvoiceDate ON Invoices(InvoiceDate DESC);
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'FeeItems')
    BEGIN
        ALTER TABLE Invoices ADD FeeItems NVARCHAR(MAX) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'ExpenseItems')
    BEGIN
        ALTER TABLE Invoices ADD ExpenseItems NVARCHAR(MAX) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'BvaRefId')
    BEGIN
        ALTER TABLE Invoices ADD BvaRefId NVARCHAR(100) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'RecipientPan')
    BEGIN
        ALTER TABLE Invoices ADD RecipientPan NVARCHAR(50) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'RecipientGst')
    BEGIN
        ALTER TABLE Invoices ADD RecipientGst NVARCHAR(100) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'HearingItems')
    BEGIN
        ALTER TABLE Invoices ADD HearingItems NVARCHAR(MAX) NULL;
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'HearingFees')
    BEGIN
        ALTER TABLE Invoices ADD HearingFees DECIMAL(18,2) DEFAULT 0;
    END",

    // Library Module
    "IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'LibraryItems')
    BEGIN
        CREATE TABLE LibraryItems (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            Title NVARCHAR(255) NOT NULL,
            Description NVARCHAR(MAX) NULL,
            ItemType NVARCHAR(50) NOT NULL,
            Category NVARCHAR(100) NULL,
            FilePath NVARCHAR(500) NULL,
            FileName NVARCHAR(255) NULL,
            FileSize BIGINT NULL,
            FileExtension NVARCHAR(50) NULL,
            ExternalUrl NVARCHAR(1000) NULL,
            Tags NVARCHAR(255) NULL,
            IsPinned BIT DEFAULT 0,
            UploadedByUserId INT NULL,
            UploadedByName NVARCHAR(100) NULL,
            CreatedAt DATETIME DEFAULT GETDATE(),
            UpdatedAt DATETIME DEFAULT GETDATE()
        );
        CREATE INDEX IX_LibraryItems_ItemType ON LibraryItems (ItemType);
        CREATE INDEX IX_LibraryItems_Category ON LibraryItems (Category);
        CREATE INDEX IX_LibraryItems_CreatedAt ON LibraryItems (CreatedAt DESC);
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[LibraryItems]') AND name = 'FilesJson')
    BEGIN
        ALTER TABLE LibraryItems ADD FilesJson NVARCHAR(MAX) NULL;
    END",

    // Global App Settings Table (Task Overdue Alert Days Config)
    "IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[AppSettings]') AND type in (N'U'))
    BEGIN
        CREATE TABLE AppSettings (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            SettingKey NVARCHAR(100) NOT NULL UNIQUE,
            SettingValue NVARCHAR(MAX) NOT NULL,
            UpdatedAt DATETIME DEFAULT GETDATE()
        );
    END",

    "IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'task_overdue_alert_days')
    BEGIN
        INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('task_overdue_alert_days', '7', GETDATE());
    END"
];


$executed = 0;
foreach ($queries as $sql) {
    $stmt = sqlsrv_query($conn, $sql);
    if ($stmt === false) {
        die(json_encode(array("status" => "error", "error" => sqlsrv_errors())));
    }
    $executed++;
}

echo json_encode(array(
    "status" => "success",
    "message" => "All database migrations executed successfully ($executed queries processed)."
));
?>
