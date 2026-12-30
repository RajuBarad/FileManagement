const express = require('express');
const { query, formatSqlError } = require('../../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDate,
  formatDateTime,
  parseJsonSafe,
  safeInt,
  safeFloat,
  normalizeNullableInt
} = require('../../utils/helpers');

const router = express.Router();

function computeInvoiceValues(data) {
  const invoiceDate = data.invoiceDate || formatDate(new Date());

  const feeItems = Array.isArray(data.feeItems) ? data.feeItems : [];
  let profFees = 0;
  if (feeItems.length > 0) {
    for (const item of feeItems) profFees += safeFloat(item?.amount, 0);
  } else {
    profFees = safeFloat(data.professionalFees, 0);
  }

  const hearingItems = Array.isArray(data.hearingItems) ? data.hearingItems : [];
  let hearingFees = 0;
  if (hearingItems.length > 0) {
    for (const hItem of hearingItems) hearingFees += safeFloat(hItem?.amount, 0);
  } else {
    hearingFees = safeFloat(data.hearingFees, 0);
  }

  const expenseItems = Array.isArray(data.expenseItems) ? data.expenseItems : [];
  let expenses = 0;
  if (expenseItems.length > 0) {
    for (const item of expenseItems) expenses += safeFloat(item?.amount, 0);
  } else {
    expenses = safeFloat(data.outOfPocketExpenses, 0);
  }

  const total =
    data.totalAmount !== undefined && data.totalAmount !== null
      ? safeFloat(data.totalAmount, profFees + hearingFees + expenses)
      : profFees + hearingFees + expenses;

  const pan = data.panNo
    ? String(data.panNo).trim()
    : data.recipientPan
      ? String(data.recipientPan).trim()
      : null;
  const recipientGst = data.recipientGst ? String(data.recipientGst).trim() : null;
  const gstin = data.gstin ? String(data.gstin).trim() : 'Under RCM applicable to Recipient';
  const bvaRefId = data.bvaRefId ? String(data.bvaRefId).trim() : null;

  return [
    String(data.invoiceNo).trim(),
    invoiceDate,
    normalizeNullableInt(data.clientId),
    String(data.clientName).trim(),
    data.clientAddress ?? null,
    pan,
    gstin,
    data.particularsTitle ?? 'Bill for Professional Services',
    data.matter ?? null,
    data.paymentType ?? null,
    profFees,
    hearingFees,
    expenses,
    data.expensesNote ?? null,
    feeItems.length > 0 ? JSON.stringify(feeItems) : null,
    hearingItems.length > 0 ? JSON.stringify(hearingItems) : null,
    expenseItems.length > 0 ? JSON.stringify(expenseItems) : null,
    total,
    data.amountInWords ?? null,
    data.bankName ?? 'Bank of India, Bedipara Br., Rajkot',
    data.accountName ?? 'Bharat Vasoya & Associates',
    data.accountNo ?? '310820110000514',
    data.ifscCode ?? 'BKID0003108',
    data.firmPan ?? 'AAHFB3723C',
    data.jurisdiction ?? 'Rajkot City',
    data.status ?? 'Pending',
    data.remarks ?? null,
    bvaRefId,
    pan,
    recipientGst
  ];
}

// GET /masters/invoice/list(.php)
registerBoth(
  router,
  'get',
  '/list',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT i.Id, i.InvoiceNo, i.InvoiceDate, i.ClientId, i.ClientName, i.ClientAddress,
              i.PanNo, i.Gstin, i.ParticularsTitle, i.Matter, i.PaymentType,
              i.ProfessionalFees, i.OutOfPocketExpenses, i.ExpensesNote,
              i.FeeItems, i.ExpenseItems, i.HearingItems, i.HearingFees,
              i.TotalAmount, i.AmountInWords, i.BankName, i.AccountName, i.AccountNo,
              i.IfscCode, i.FirmPan, i.Jurisdiction, i.Status, i.Remarks, i.CreatedAt, i.UpdatedAt,
              i.BvaRefId, i.RecipientPan, i.RecipientGst,
              c.Name as ClientMasterName, c.MobileNo as ClientMobileNo, c.Email as ClientEmail
       FROM Invoices i
       LEFT JOIN Clients c ON i.ClientId = c.Id
       ORDER BY i.InvoiceDate DESC, i.Id DESC`
    );

    const invoices = (result.recordset || []).map((row) => {
      let feeItems = parseJsonSafe(row.FeeItems, []);
      if (!Array.isArray(feeItems)) feeItems = [];
      if (feeItems.length === 0 && (safeFloat(row.ProfessionalFees, 0) > 0 || row.Matter)) {
        feeItems = [
          {
            name: row.Matter || 'PROFESSIONAL FEES',
            subText: row.PaymentType || '',
            amount: safeFloat(row.ProfessionalFees, 0)
          }
        ];
      }

      let expenseItems = parseJsonSafe(row.ExpenseItems, []);
      if (!Array.isArray(expenseItems)) expenseItems = [];
      if (expenseItems.length === 0 && safeFloat(row.OutOfPocketExpenses, 0) > 0) {
        expenseItems = [
          {
            name: row.ExpensesNote || 'Out of Pocket Expenses',
            subText: '',
            amount: safeFloat(row.OutOfPocketExpenses, 0)
          }
        ];
      }

      let hearingItems = parseJsonSafe(row.HearingItems, []);
      if (!Array.isArray(hearingItems)) hearingItems = [];

      return {
        id: safeInt(row.Id),
        invoiceNo: row.InvoiceNo,
        invoiceDate: formatDate(row.InvoiceDate),
        clientId: row.ClientId ? safeInt(row.ClientId) : null,
        clientName: row.ClientName || row.ClientMasterName,
        clientAddress: row.ClientAddress,
        clientMobileNo: row.ClientMobileNo ?? null,
        clientEmail: row.ClientEmail ?? null,
        panNo: row.PanNo || row.RecipientPan || null,
        gstin: row.Gstin ?? 'Under RCM applicable to Recipient',
        particularsTitle: row.ParticularsTitle,
        matter: row.Matter,
        paymentType: row.PaymentType,
        professionalFees: safeFloat(row.ProfessionalFees, 0),
        hearingFees: safeFloat(row.HearingFees, 0),
        outOfPocketExpenses: safeFloat(row.OutOfPocketExpenses, 0),
        expensesNote: row.ExpensesNote,
        feeItems,
        hearingItems,
        expenseItems,
        totalAmount: safeFloat(row.TotalAmount, 0),
        amountInWords: row.AmountInWords,
        bankName: row.BankName,
        accountName: row.AccountName,
        accountNo: row.AccountNo,
        ifscCode: row.IfscCode,
        firmPan: row.FirmPan,
        jurisdiction: row.Jurisdiction,
        bvaRefId: row.BvaRefId ?? null,
        recipientPan: row.RecipientPan || row.PanNo || null,
        recipientGst: row.RecipientGst ?? null,
        status: row.Status ?? 'Pending',
        remarks: row.Remarks,
        createdAt: formatDateTime(row.CreatedAt),
        updatedAt: formatDateTime(row.UpdatedAt)
      };
    });

    return res.json(invoices);
  })
);

// POST /masters/invoice/create(.php)
registerBoth(
  router,
  'post',
  '/create',
  asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.invoiceNo || !data.clientName) {
      return res
        .status(400)
        .json({ message: 'Incomplete data. Invoice Number and Client Name are required.' });
    }

    const chk = await query('SELECT Id FROM Invoices WHERE InvoiceNo = ?', [data.invoiceNo]);
    if (chk.recordset?.length > 0) {
      return res
        .status(409)
        .json({ message: 'Invoice number already exists. Please choose a different number.' });
    }

    try {
      await query(
        `INSERT INTO Invoices (
          InvoiceNo, InvoiceDate, ClientId, ClientName, ClientAddress, PanNo, Gstin,
          ParticularsTitle, Matter, PaymentType, ProfessionalFees, HearingFees, OutOfPocketExpenses,
          ExpensesNote, FeeItems, HearingItems, ExpenseItems, TotalAmount, AmountInWords, BankName, AccountName, AccountNo,
          IfscCode, FirmPan, Jurisdiction, Status, Remarks, BvaRefId, RecipientPan, RecipientGst, CreatedAt, UpdatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, GETDATE(), GETDATE())`,
        computeInvoiceValues(data)
      );
      return res.status(201).json({ message: 'Invoice was created successfully.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to create invoice.', error: formatSqlError(err) });
    }
  })
);

// POST/PUT /masters/invoice/update(.php)
const updateHandler = asyncHandler(async (req, res) => {
  const data = req.body || {};
  if (!data.id || !data.invoiceNo || !data.clientName) {
    return res
      .status(400)
      .json({ message: 'Incomplete data. ID, Invoice Number and Client Name are required.' });
  }

  const chk = await query('SELECT Id FROM Invoices WHERE InvoiceNo = ? AND Id != ?', [
    data.invoiceNo,
    data.id
  ]);
  if (chk.recordset?.length > 0) {
    return res
      .status(409)
      .json({ message: 'Another invoice already has this invoice number.' });
  }

  try {
    await query(
      `UPDATE Invoices SET
        InvoiceNo = ?, InvoiceDate = ?, ClientId = ?, ClientName = ?, ClientAddress = ?,
        PanNo = ?, Gstin = ?, ParticularsTitle = ?, Matter = ?, PaymentType = ?,
        ProfessionalFees = ?, HearingFees = ?, OutOfPocketExpenses = ?, ExpensesNote = ?,
        FeeItems = ?, HearingItems = ?, ExpenseItems = ?, TotalAmount = ?, AmountInWords = ?,
        BankName = ?, AccountName = ?, AccountNo = ?, IfscCode = ?, FirmPan = ?, Jurisdiction = ?,
        Status = ?, Remarks = ?, BvaRefId = ?, RecipientPan = ?, RecipientGst = ?,
        UpdatedAt = GETDATE()
      WHERE Id = ?`,
      [...computeInvoiceValues(data), data.id]
    );
    return res.json({ message: 'Invoice was updated successfully.' });
  } catch (err) {
    return res.status(500).json({ message: 'Unable to update invoice.', error: formatSqlError(err) });
  }
});
registerBoth(router, 'post', '/update', updateHandler);
registerBoth(router, 'put', '/update', updateHandler);

// POST/DELETE /masters/invoice/delete(.php)
const deleteHandler = asyncHandler(async (req, res) => {
  const id = req.body?.id ?? req.query?.id;
  if (!id) return res.status(400).json({ message: 'Incomplete data. ID is required.' });
  try {
    await query('DELETE FROM Invoices WHERE Id = ?', [id]);
    return res.json({ message: 'Invoice was deleted successfully.' });
  } catch (err) {
    return res.status(500).json({ message: 'Unable to delete invoice.', error: formatSqlError(err) });
  }
});
registerBoth(router, 'post', '/delete', deleteHandler);
registerBoth(router, 'delete', '/delete', deleteHandler);

// GET /masters/invoice/get_next_number(.php)
registerBoth(
  router,
  'get',
  '/get_next_number',
  asyncHandler(async (_req, res) => {
    const result = await query('SELECT TOP 50 InvoiceNo FROM Invoices ORDER BY Id DESC');
    let maxNum = 0;
    let prefix = 'R/LEGAL/';
    let padLength = 3;

    for (const row of result.recordset || []) {
      const inv = String(row.InvoiceNo || '').trim();
      const m = inv.match(/^(.*?\/)(\d+)$/);
      if (m) {
        prefix = m[1];
        const num = parseInt(m[2], 10);
        if (num > maxNum) {
          maxNum = num;
          padLength = Math.max(padLength, m[2].length);
        }
      }
    }

    const nextInvoiceNo =
      maxNum === 0 ? 'R/LEGAL/001' : `${prefix}${String(maxNum + 1).padStart(padLength, '0')}`;
    return res.json({ nextInvoiceNo });
  })
);

module.exports = router;
