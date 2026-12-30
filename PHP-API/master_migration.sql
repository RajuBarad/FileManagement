USE FileManagerDB;
GO

-- =============================================
-- Comprehensive Master Migration Script
-- Covers: Base Schema, Hierarchy Columns, BoardSections, Master Tables, File Locks & Trash
-- =============================================

-- 1. Users Table Updates
IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Users]') AND name = 'ParentUserId')
BEGIN
    ALTER TABLE Users ADD ParentUserId NVARCHAR(36) NULL;
    PRINT 'Added ParentUserId column to Users table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Users]') AND name = 'FullName')
BEGIN
    ALTER TABLE Users ADD FullName NVARCHAR(150) NULL;
    PRINT 'Added FullName column to Users table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Users]') AND name = 'AuthToken')
BEGIN
    ALTER TABLE Users ADD AuthToken NVARCHAR(255) NULL;
    PRINT 'Added AuthToken column to Users table.';
END
GO

-- 2. Files Table Updates
IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'FileSize')
BEGIN
    ALTER TABLE Files ADD FileSize BIGINT NULL;
    PRINT 'Added FileSize column to Files table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'IsLocked')
BEGIN
    ALTER TABLE Files ADD IsLocked BIT DEFAULT 0;
    PRINT 'Added IsLocked column to Files table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'LockedByUserId')
BEGIN
    ALTER TABLE Files ADD LockedByUserId INT NULL;
    PRINT 'Added LockedByUserId column to Files table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Files]') AND name = 'LockedOn')
BEGIN
    ALTER TABLE Files ADD LockedOn DATETIME NULL;
    PRINT 'Added LockedOn column to Files table.';
END
GO

-- 3. Tasks Table & Hierarchy Updates
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Tasks]') AND type in (N'U'))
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
    PRINT 'Created Tasks table.';
END
ELSE
BEGIN
    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'ParentTaskId')
    BEGIN
        ALTER TABLE Tasks ADD ParentTaskId NVARCHAR(36) NULL;
        PRINT 'Added ParentTaskId column to Tasks table.';
    END
END
GO

-- 4. BoardSections Table & Default Seeds
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[BoardSections]') AND type in (N'U'))
BEGIN
    CREATE TABLE BoardSections (
        Id NVARCHAR(100) PRIMARY KEY,
        Name NVARCHAR(100) NOT NULL,
        Color NVARCHAR(50) NOT NULL DEFAULT 'indigo',
        IsCustom BIT NOT NULL DEFAULT 0,
        IsCompletedSection BIT NOT NULL DEFAULT 0,
        SortOrder INT NOT NULL DEFAULT 0
    );
    PRINT 'Created BoardSections table.';
END
GO

IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Pending')
BEGIN
    INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Pending', 'To Do', 'gray', 0, 0, 1);
END
IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'In Progress')
BEGIN
    INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('In Progress', 'In Progress', 'blue', 0, 0, 2);
END
IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Review')
BEGIN
    INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Review', 'Review', 'purple', 0, 0, 3);
END
IF NOT EXISTS (SELECT * FROM BoardSections WHERE Id = 'Done')
BEGIN
    INSERT INTO BoardSections (Id, Name, Color, IsCustom, IsCompletedSection, SortOrder) VALUES ('Done', 'Done', 'green', 0, 1, 4);
END
GO

-- 5. TaskAssignments Table
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[TaskAssignments]') AND type in (N'U'))
BEGIN
    CREATE TABLE TaskAssignments (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        TaskId INT NOT NULL,
        UserId INT NOT NULL,
        AssignedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
        FOREIGN KEY (UserId) REFERENCES Users(Id)
    );
    PRINT 'Created TaskAssignments table.';
END
GO

-- 6. StarredFiles Table
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[StarredFiles]') AND type in (N'U'))
BEGIN
    CREATE TABLE StarredFiles (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        FileId UNIQUEIDENTIFIER NOT NULL,
        UserId INT NOT NULL,
        StarredAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (FileId) REFERENCES Files(Id) ON DELETE CASCADE,
        FOREIGN KEY (UserId) REFERENCES Users(Id)
    );
    PRINT 'Created StarredFiles table.';
END
GO

-- 7. Notifications & Web Push Tables
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Notifications]') AND type in (N'U'))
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
    PRINT 'Created Notifications table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'RelatedId')
BEGIN
    ALTER TABLE Notifications ADD RelatedId UNIQUEIDENTIFIER NULL;
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'ActionUrl')
BEGIN
    ALTER TABLE Notifications ADD ActionUrl NVARCHAR(500) NULL;
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Notifications]') AND name = 'CreatedByUserId')
BEGIN
    ALTER TABLE Notifications ADD CreatedByUserId INT NULL;
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSubscriptions]') AND type in (N'U'))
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
    PRINT 'Created PushSubscriptions table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[PushSettings]') AND type in (N'U'))
BEGIN
    CREATE TABLE PushSettings (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        SettingKey NVARCHAR(100) NOT NULL UNIQUE,
        SettingValue NVARCHAR(MAX) NOT NULL,
        UpdatedAt DATETIME DEFAULT GETDATE()
    );
    PRINT 'Created PushSettings table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[AppSettings]') AND type in (N'U'))
BEGIN
    CREATE TABLE AppSettings (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        SettingKey NVARCHAR(100) NOT NULL UNIQUE,
        SettingValue NVARCHAR(MAX) NOT NULL,
        UpdatedAt DATETIME DEFAULT GETDATE()
    );
    INSERT INTO AppSettings (SettingKey, SettingValue) VALUES ('task_overdue_alert_days', '7');
    PRINT 'Created AppSettings table.';
END
GO

-- 8. Master Tables (Countries, States, Districts, Talukas, Villages, Channels, Applications, ScopesOfWork, Clients)
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Countries]') AND type in (N'U'))
BEGIN
    CREATE TABLE Countries (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE()
    );
    INSERT INTO Countries (Name) VALUES ('India');
    PRINT 'Created Countries table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[States]') AND type in (N'U'))
BEGIN
    CREATE TABLE States (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        CountryId INT NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (CountryId) REFERENCES Countries(Id)
    );
    DECLARE @IndiaId INT = (SELECT Id FROM Countries WHERE Name = 'India');
    IF @IndiaId IS NOT NULL
        INSERT INTO States (Name, CountryId) VALUES ('Gujarat', @IndiaId);
    PRINT 'Created States table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Districts]') AND type in (N'U'))
BEGIN
    CREATE TABLE Districts (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        StateId INT NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (StateId) REFERENCES States(Id)
    );
    DECLARE @GujaratId INT = (SELECT Id FROM States WHERE Name = 'Gujarat');
    IF @GujaratId IS NOT NULL
        INSERT INTO Districts (Name, StateId) VALUES ('Default District', @GujaratId);
    PRINT 'Created Districts table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Talukas]') AND type in (N'U'))
BEGIN
    CREATE TABLE Talukas (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        DistrictId INT NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (DistrictId) REFERENCES Districts(Id)
    );
    PRINT 'Created Talukas table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Villages]') AND type in (N'U'))
BEGIN
    CREATE TABLE Villages (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        TalukaId INT NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (TalukaId) REFERENCES Talukas(Id)
    );
    PRINT 'Created Villages table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Channels]') AND type in (N'U'))
BEGIN
    CREATE TABLE Channels (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        ReminderDays INT DEFAULT 0,
        CreatedAt DATETIME DEFAULT GETDATE()
    );
    PRINT 'Created Channels table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Applications]') AND type in (N'U'))
BEGIN
    CREATE TABLE Applications (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        VisitingDate DATE NOT NULL,
        VisitorName NVARCHAR(255) NOT NULL,
        MobileNo NVARCHAR(20) NULL,
        VillageId INT NOT NULL,
        Description NVARCHAR(MAX) NULL,
        Reference NVARCHAR(MAX) NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (VillageId) REFERENCES Villages(Id)
    );
    PRINT 'Created Applications table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[ScopesOfWork]') AND type in (N'U'))
BEGIN
    CREATE TABLE ScopesOfWork (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        CreatedAt DATETIME DEFAULT GETDATE()
    );
    PRINT 'Created ScopesOfWork table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Clients]') AND type in (N'U'))
BEGIN
    CREATE TABLE Clients (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(255) NOT NULL,
        MobileNo NVARCHAR(20) NULL,
        Email NVARCHAR(255) NULL,
        Address NVARCHAR(MAX) NULL,
        VillageId INT NULL,
        CreatedAt DATETIME DEFAULT GETDATE(),
        FOREIGN KEY (VillageId) REFERENCES Villages(Id)
    );
    PRINT 'Created Clients table.';
END
GO

-- 9. Invoices / Bills Master Table
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[Invoices]') AND type in (N'U'))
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

    PRINT 'Created Invoices table.';
END
ELSE
BEGIN
    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'FeeItems')
    BEGIN
        ALTER TABLE Invoices ADD FeeItems NVARCHAR(MAX) NULL;
        PRINT 'Added FeeItems column to Invoices table.';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'ExpenseItems')
    BEGIN
        ALTER TABLE Invoices ADD ExpenseItems NVARCHAR(MAX) NULL;
        PRINT 'Added ExpenseItems column to Invoices table.';
    END
END
GO

-- 10. Tasks UpdatedAt / CompletedAt safety columns
IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'UpdatedAt')
BEGIN
    ALTER TABLE Tasks ADD UpdatedAt DATETIME NULL;
    PRINT 'Added UpdatedAt column to Tasks table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Tasks]') AND name = 'CompletedAt')
BEGIN
    ALTER TABLE Tasks ADD CompletedAt DATETIME NULL;
    PRINT 'Added CompletedAt column to Tasks table.';
END
GO

-- 11. Google Calendar 2-Way Sync Tables & AppSettings
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleCalendarConnections]') AND type in (N'U'))
BEGIN
    CREATE TABLE GoogleCalendarConnections (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        UserId INT NOT NULL UNIQUE,
        GoogleEmail NVARCHAR(255) NULL,
        CalendarId NVARCHAR(255) NOT NULL DEFAULT 'primary',
        CalendarName NVARCHAR(255) NULL,
        CalendarMode NVARCHAR(30) NOT NULL DEFAULT 'primary',
        SyncScope NVARCHAR(30) NOT NULL DEFAULT 'all',
        AccessToken NVARCHAR(MAX) NULL,
        RefreshToken NVARCHAR(MAX) NULL,
        TokenExpiresAt DATETIME2 NULL,
        SyncToken NVARCHAR(500) NULL,
        SyncEnabled BIT NOT NULL DEFAULT 1,
        LastSyncedAt DATETIME2 NULL,
        LastError NVARCHAR(500) NULL,
        CreatedAt DATETIME2 DEFAULT GETDATE(),
        UpdatedAt DATETIME2 DEFAULT GETDATE(),
        FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
    );
    PRINT 'Created GoogleCalendarConnections table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[TaskCalendarEvents]') AND type in (N'U'))
BEGIN
    DECLARE @gcalTaskIdType NVARCHAR(50);
    SELECT TOP 1 @gcalTaskIdType = UPPER(DATA_TYPE)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'Tasks' AND COLUMN_NAME = 'Id';

    DECLARE @gcalTaskIdSqlType NVARCHAR(30) = CASE WHEN @gcalTaskIdType = 'UNIQUEIDENTIFIER' THEN N'UNIQUEIDENTIFIER' ELSE N'INT' END;
    DECLARE @gcalCreateSql NVARCHAR(MAX) = N'
        CREATE TABLE TaskCalendarEvents (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            TaskId ' + @gcalTaskIdSqlType + N' NOT NULL,
            UserId INT NOT NULL,
            CalendarId NVARCHAR(255) NOT NULL DEFAULT ''primary'',
            GoogleEventId NVARCHAR(255) NOT NULL,
            GoogleEtag NVARCHAR(255) NULL,
            HtmlLink NVARCHAR(500) NULL,
            LastSyncedHash NVARCHAR(64) NULL,
            SyncStatus NVARCHAR(30) NOT NULL DEFAULT ''synced'',
            LastError NVARCHAR(500) NULL,
            LastPushedAt DATETIME2 NULL,
            LastPulledAt DATETIME2 NULL,
            FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
            FOREIGN KEY (UserId) REFERENCES Users(Id),
            CONSTRAINT UQ_TaskCalendar_Task_User UNIQUE (TaskId, UserId)
        );
        CREATE INDEX IX_TaskCalendarEvents_UserEvent ON TaskCalendarEvents (UserId, GoogleEventId);';

    EXEC sp_executesql @gcalCreateSql;
    PRINT 'Created TaskCalendarEvents table.';
END
GO

IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[GoogleOAuthStates]') AND type in (N'U'))
BEGIN
    CREATE TABLE GoogleOAuthStates (
        StateToken VARCHAR(128) PRIMARY KEY,
        UserId INT NOT NULL,
        OriginUrl NVARCHAR(500) NULL,
        ExpiresAt DATETIME2 NOT NULL,
        CreatedAt DATETIME2 DEFAULT GETDATE(),
        FOREIGN KEY (UserId) REFERENCES Users(Id) ON DELETE CASCADE
    );
    PRINT 'Created GoogleOAuthStates table.';
END
GO

IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'google_oauth_client_id')
BEGIN
    INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('google_oauth_client_id', '', GETDATE());
END
IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'google_oauth_client_secret')
BEGIN
    INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('google_oauth_client_secret', '', GETDATE());
END
IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'google_oauth_redirect_uri')
BEGIN
    INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('google_oauth_redirect_uri', '', GETDATE());
END
IF NOT EXISTS (SELECT 1 FROM AppSettings WHERE SettingKey = 'google_calendar_enabled')
BEGIN
    INSERT INTO AppSettings (SettingKey, SettingValue, UpdatedAt) VALUES ('google_calendar_enabled', '1', GETDATE());
END
GO

PRINT 'Master migration completed successfully.';

