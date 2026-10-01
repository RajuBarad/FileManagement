<?php
// PHP-API/add_invoice_custom_columns.php
include_once 'config/db.php';
header("Content-Type: application/json; charset=UTF-8");

$queries = [
    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'BvaRefId')
    BEGIN
        ALTER TABLE Invoices ADD BvaRefId NVARCHAR(100) NULL;
        PRINT 'Added BvaRefId column to Invoices.';
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'RecipientPan')
    BEGIN
        ALTER TABLE Invoices ADD RecipientPan NVARCHAR(50) NULL;
        PRINT 'Added RecipientPan column to Invoices.';
    END",

    "IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[Invoices]') AND name = 'RecipientGst')
    BEGIN
        ALTER TABLE Invoices ADD RecipientGst NVARCHAR(100) NULL;
        PRINT 'Added RecipientGst column to Invoices.';
    END"
];

$errors = [];
foreach ($queries as $sql) {
    $stmt = sqlsrv_query($conn, $sql);
    if ($stmt === false) {
        $errors[] = sqlsrv_errors();
    }
}

if (!empty($errors)) {
    echo json_encode(array("status" => "error", "error" => $errors));
} else {
    echo json_encode(array("status" => "success", "message" => "Invoice columns (BvaRefId, RecipientPan, RecipientGst) ensured successfully."));
}
?>
