const express = require('express');
const { query, withTransaction, formatSqlError } = require('../../config/db');
const {
  registerBoth,
  asyncHandler,
  formatDateTime,
  safeInt,
  normalizeNullableInt
} = require('../../utils/helpers');
const { logUserActivity } = require('../../services/activityLogger');

function createChannelRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        'SELECT Id, Name, ReminderDays, IsDefault, Sequence, CreatedAt FROM Channels ORDER BY Sequence ASC, Name ASC'
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          reminderDays: row.ReminderDays,
          isDefault: Boolean(row.IsDefault),
          sequence: safeInt(row.Sequence, 0),
          createdAt: formatDateTime(row.CreatedAt)
        }))
      );
    })
  );

  registerBoth(
    router,
    'post',
    '/create',
    asyncHandler(async (req, res) => {
      const data = req.body || {};
      if (!data.name) {
        return res.status(400).json({ message: 'Unable to create channel. Data is incomplete.' });
      }
      const reminderDays = safeInt(data.reminderDays, 0);
      const isDefault = data.isDefault ? 1 : 0;
      const sequence = safeInt(data.sequence, 0);

      if (isDefault === 1) await query('UPDATE Channels SET IsDefault = 0');

      const result = await query(
        'INSERT INTO Channels (Name, ReminderDays, IsDefault, Sequence) OUTPUT INSERTED.Id VALUES (?, ?, ?, ?)',
        [data.name, reminderDays, isDefault, sequence]
      );
      const id = result.recordset?.[0]?.Id;
      await logUserActivity(null, 'Masters', 'Create Channel', data.name, id, `Created channel '${data.name}'`, null, null, req);
      return res.status(201).json({ message: 'Channel was created.', id });
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id || !data.name) {
      return res.status(400).json({ message: 'Unable to update channel. Data is incomplete.' });
    }
    const reminderDays = safeInt(data.reminderDays, 0);
    const isDefault = data.isDefault ? 1 : 0;
    const sequence = safeInt(data.sequence, 0);
    if (isDefault === 1) await query('UPDATE Channels SET IsDefault = 0');

    await query(
      'UPDATE Channels SET Name = ?, ReminderDays = ?, IsDefault = ?, Sequence = ? WHERE Id = ?',
      [data.name, reminderDays, isDefault, sequence, data.id]
    );
    return res.json({ message: 'Channel was updated.' });
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete channel. Data is incomplete.' });
    }
    await query('DELETE FROM Channels WHERE Id = ?', [id]);
    await logUserActivity(null, 'Masters', 'Delete Channel', `Channel #${id}`, id, `Deleted channel #${id}`, null, null, req);
    return res.json({ message: 'Channel was deleted.' });
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  registerBoth(
    router,
    'post',
    '/update_sequence',
    asyncHandler(async (req, res) => {
      const ids = req.body?.ids;
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Unable to update sequences. Data is incomplete.' });
      }
      await withTransaction(async (tx) => {
        for (let i = 0; i < ids.length; i++) {
          await query('UPDATE Channels SET Sequence = ? WHERE Id = ?', [i + 1, ids[i]], tx);
        }
      });
      return res.json({ message: 'Sequences updated successfully.' });
    })
  );

  return router;
}

function createFollowupRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        'SELECT Id, Name, ReminderDays, IsDefault, IsCompleted, Sequence, CreatedAt FROM Followups ORDER BY Sequence ASC, Name ASC'
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          reminderDays: row.ReminderDays,
          isDefault: Boolean(row.IsDefault),
          isCompleted: Boolean(row.IsCompleted),
          sequence: safeInt(row.Sequence, 0),
          createdAt: formatDateTime(row.CreatedAt)
        }))
      );
    })
  );

  registerBoth(
    router,
    'post',
    '/create',
    asyncHandler(async (req, res) => {
      const data = req.body || {};
      if (!data.name) {
        return res.status(400).json({ message: 'Unable to create followup status. Data is incomplete.' });
      }
      const reminderDays = safeInt(data.reminderDays, 0);
      const isDefault = data.isDefault ? 1 : 0;
      const isCompleted = data.isCompleted ? 1 : 0;
      const sequence = safeInt(data.sequence, 0);

      if (isDefault === 1) await query('UPDATE Followups SET IsDefault = 0');
      if (isCompleted === 1) await query('UPDATE Followups SET IsCompleted = 0');

      const result = await query(
        'INSERT INTO Followups (Name, ReminderDays, IsDefault, IsCompleted, Sequence) OUTPUT INSERTED.Id VALUES (?, ?, ?, ?, ?)',
        [data.name, reminderDays, isDefault, isCompleted, sequence]
      );
      return res
        .status(201)
        .json({ message: 'Followup status was created.', id: result.recordset?.[0]?.Id });
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id || !data.name) {
      return res.status(400).json({ message: 'Unable to update followup status. Data is incomplete.' });
    }
    const reminderDays = safeInt(data.reminderDays, 0);
    const isDefault = data.isDefault ? 1 : 0;
    const isCompleted = data.isCompleted ? 1 : 0;
    const sequence = safeInt(data.sequence, 0);

    if (isDefault === 1) await query('UPDATE Followups SET IsDefault = 0');
    if (isCompleted === 1) await query('UPDATE Followups SET IsCompleted = 0');

    await query(
      'UPDATE Followups SET Name = ?, ReminderDays = ?, IsDefault = ?, IsCompleted = ?, Sequence = ? WHERE Id = ?',
      [data.name, reminderDays, isDefault, isCompleted, sequence, data.id]
    );
    return res.json({ message: 'Followup status was updated.' });
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete followup status. Data is incomplete.' });
    }
    await query('DELETE FROM Followups WHERE Id = ?', [id]);
    return res.json({ message: 'Followup status was deleted.' });
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  registerBoth(
    router,
    'post',
    '/update_sequence',
    asyncHandler(async (req, res) => {
      const ids = req.body?.ids;
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Unable to update sequences. Data is incomplete.' });
      }
      await withTransaction(async (tx) => {
        for (let i = 0; i < ids.length; i++) {
          await query('UPDATE Followups SET Sequence = ? WHERE Id = ?', [i + 1, ids[i]], tx);
        }
      });
      return res.json({ message: 'Sequences updated successfully.' });
    })
  );

  return router;
}

function createScopeOfWorkRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query('SELECT Id, Name, CreatedAt FROM ScopesOfWork ORDER BY Name ASC');
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          createdAt: formatDateTime(row.CreatedAt)
        }))
      );
    })
  );

  registerBoth(
    router,
    'post',
    '/create',
    asyncHandler(async (req, res) => {
      const { name } = req.body || {};
      if (!name) return res.status(400).json({ message: 'Incomplete data. Name is required.' });
      try {
        await query('INSERT INTO ScopesOfWork (Name) VALUES (?)', [name]);
        return res.status(201).json({ message: 'Scope of work was created.' });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create scope of work.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name } = req.body || {};
    if (!id || !name) {
      return res.status(400).json({ message: 'Incomplete data. ID and Name are required.' });
    }
    try {
      await query('UPDATE ScopesOfWork SET Name = ? WHERE Id = ?', [name, id]);
      return res.json({ message: 'Scope of work was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update scope of work.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) return res.status(400).json({ message: 'Incomplete data. ID is required.' });
    try {
      await query('DELETE FROM ScopesOfWork WHERE Id = ?', [id]);
      return res.json({ message: 'Scope of work was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete scope of work.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

function createClientRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        `SELECT c.Id, c.Name, c.MobileNo, c.Email, c.Address, c.VillageId,
                v.Name as VillageName, t.Name as TalukaName, d.Name as DistrictName,
                s.Name as StateName, cn.Name as CountryName, c.CreatedAt
         FROM Clients c
         LEFT JOIN Villages v ON c.VillageId = v.Id
         LEFT JOIN Talukas t ON v.TalukaId = t.Id
         LEFT JOIN Districts d ON t.DistrictId = d.Id
         LEFT JOIN States s ON d.StateId = s.Id
         LEFT JOIN Countries cn ON s.CountryId = cn.Id
         ORDER BY c.Name ASC`
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          mobileNo: row.MobileNo,
          email: row.Email,
          address: row.Address,
          villageId: row.VillageId,
          villageName: row.VillageName,
          talukaName: row.TalukaName,
          districtName: row.DistrictName,
          stateName: row.StateName,
          countryName: row.CountryName,
          createdAt: formatDateTime(row.CreatedAt)
        }))
      );
    })
  );

  registerBoth(
    router,
    'post',
    '/create',
    asyncHandler(async (req, res) => {
      const data = req.body || {};
      if (!data.name) return res.status(400).json({ message: 'Incomplete data. Name is required.' });
      try {
        await query(
          'INSERT INTO Clients (Name, MobileNo, Email, Address, VillageId) VALUES (?, ?, ?, ?, ?)',
          [
            data.name,
            data.mobileNo ?? null,
            data.email ?? null,
            data.address ?? null,
            normalizeNullableInt(data.villageId)
          ]
        );
        return res.status(201).json({ message: 'Client was created.' });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create client.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const data = req.body || {};
    if (!data.id || !data.name) {
      return res.status(400).json({ message: 'Incomplete data. ID and Name are required.' });
    }
    try {
      await query(
        'UPDATE Clients SET Name = ?, MobileNo = ?, Email = ?, Address = ?, VillageId = ? WHERE Id = ?',
        [
          data.name,
          data.mobileNo ?? null,
          data.email ?? null,
          data.address ?? null,
          normalizeNullableInt(data.villageId),
          data.id
        ]
      );
      return res.json({ message: 'Client was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update client.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) return res.status(400).json({ message: 'Incomplete data. ID is required.' });
    try {
      await query('DELETE FROM Clients WHERE Id = ?', [id]);
      return res.json({ message: 'Client was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete client.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

module.exports = {
  createChannelRouter,
  createFollowupRouter,
  createScopeOfWorkRouter,
  createClientRouter
};
