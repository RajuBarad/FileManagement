const express = require('express');
const { query, formatSqlError } = require('../../config/db');
const { registerBoth, asyncHandler, formatDateTime, safeInt } = require('../../utils/helpers');

function createCountryRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query('SELECT Id, Name, CreatedAt FROM Countries ORDER BY Name ASC');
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
      if (!name) {
        return res.status(400).json({ message: 'Unable to create country. Data is incomplete.' });
      }
      try {
        const result = await query('INSERT INTO Countries (Name) OUTPUT INSERTED.Id VALUES (?)', [name]);
        return res.status(201).json({ message: 'Country was created.', id: result.recordset?.[0]?.Id });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create country.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name } = req.body || {};
    if (!id || !name) {
      return res.status(400).json({ message: 'Unable to update country. Data is incomplete.' });
    }
    try {
      await query('UPDATE Countries SET Name = ? WHERE Id = ?', [name, id]);
      return res.json({ message: 'Country was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update country.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete country. Data is incomplete.' });
    }
    const chk = await query('SELECT COUNT(*) as count FROM States WHERE CountryId = ?', [id]);
    if (safeInt(chk.recordset?.[0]?.count, 0) > 0) {
      return res.status(400).json({ message: 'Unable to delete country. It has linked states.' });
    }
    try {
      await query('DELETE FROM Countries WHERE Id = ?', [id]);
      return res.json({ message: 'Country was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete country.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

function createStateRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        `SELECT s.Id, s.Name, s.CountryId, c.Name as CountryName, s.CreatedAt
         FROM States s
         JOIN Countries c ON s.CountryId = c.Id
         ORDER BY s.Name ASC`
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          countryId: row.CountryId,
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
      const { name, countryId } = req.body || {};
      if (!name || !countryId) {
        return res.status(400).json({ message: 'Unable to create state. Data is incomplete.' });
      }
      try {
        const result = await query(
          'INSERT INTO States (Name, CountryId) OUTPUT INSERTED.Id VALUES (?, ?)',
          [name, countryId]
        );
        return res.status(201).json({ message: 'State was created.', id: result.recordset?.[0]?.Id });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create state.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name, countryId } = req.body || {};
    if (!id || !name || !countryId) {
      return res.status(400).json({ message: 'Unable to update state. Data is incomplete.' });
    }
    try {
      await query('UPDATE States SET Name = ?, CountryId = ? WHERE Id = ?', [name, countryId, id]);
      return res.json({ message: 'State was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update state.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete state. Data is incomplete.' });
    }
    const chk = await query('SELECT COUNT(*) as count FROM Districts WHERE StateId = ?', [id]);
    if (safeInt(chk.recordset?.[0]?.count, 0) > 0) {
      return res.status(400).json({ message: 'Unable to delete state. It has linked districts.' });
    }
    try {
      await query('DELETE FROM States WHERE Id = ?', [id]);
      return res.json({ message: 'State was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete state.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

function createDistrictRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        `SELECT d.Id, d.Name, d.StateId, s.Name as StateName, d.CreatedAt
         FROM Districts d
         JOIN States s ON d.StateId = s.Id
         ORDER BY d.Name ASC`
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          stateId: row.StateId,
          stateName: row.StateName,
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
      const { name, stateId } = req.body || {};
      if (!name || !stateId) {
        return res.status(400).json({ message: 'Unable to create district. Data is incomplete.' });
      }
      try {
        const result = await query(
          'INSERT INTO Districts (Name, StateId) OUTPUT INSERTED.Id VALUES (?, ?)',
          [name, stateId]
        );
        return res.status(201).json({ message: 'District was created.', id: result.recordset?.[0]?.Id });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create district.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name, stateId } = req.body || {};
    if (!id || !name || !stateId) {
      return res.status(400).json({ message: 'Unable to update district. Data is incomplete.' });
    }
    try {
      await query('UPDATE Districts SET Name = ?, StateId = ? WHERE Id = ?', [name, stateId, id]);
      return res.json({ message: 'District was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update district.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete district. Data is incomplete.' });
    }
    const chk = await query('SELECT COUNT(*) as count FROM Talukas WHERE DistrictId = ?', [id]);
    if (safeInt(chk.recordset?.[0]?.count, 0) > 0) {
      return res.status(400).json({ message: 'Unable to delete district. It has linked talukas.' });
    }
    try {
      await query('DELETE FROM Districts WHERE Id = ?', [id]);
      return res.json({ message: 'District was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete district.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

function createTalukaRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        `SELECT t.Id, t.Name, t.DistrictId, d.Name as DistrictName, t.CreatedAt
         FROM Talukas t
         JOIN Districts d ON t.DistrictId = d.Id
         ORDER BY t.Name ASC`
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          districtId: row.DistrictId,
          districtName: row.DistrictName,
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
      const { name, districtId } = req.body || {};
      if (!name || !districtId) {
        return res.status(400).json({ message: 'Unable to create taluka. Data is incomplete.' });
      }
      try {
        const result = await query(
          'INSERT INTO Talukas (Name, DistrictId) OUTPUT INSERTED.Id VALUES (?, ?)',
          [name, districtId]
        );
        return res.status(201).json({ message: 'Taluka was created.', id: result.recordset?.[0]?.Id });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create taluka.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name, districtId } = req.body || {};
    if (!id || !name || !districtId) {
      return res.status(400).json({ message: 'Unable to update taluka. Data is incomplete.' });
    }
    try {
      await query('UPDATE Talukas SET Name = ?, DistrictId = ? WHERE Id = ?', [name, districtId, id]);
      return res.json({ message: 'Taluka was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update taluka.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete taluka. Data is incomplete.' });
    }
    const chk = await query('SELECT COUNT(*) as count FROM Villages WHERE TalukaId = ?', [id]);
    if (safeInt(chk.recordset?.[0]?.count, 0) > 0) {
      return res.status(400).json({ message: 'Unable to delete taluka. It has linked villages.' });
    }
    try {
      await query('DELETE FROM Talukas WHERE Id = ?', [id]);
      return res.json({ message: 'Taluka was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete taluka.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

function createVillageRouter() {
  const router = express.Router();

  registerBoth(
    router,
    'get',
    '/list',
    asyncHandler(async (_req, res) => {
      const result = await query(
        `SELECT v.Id, v.Name, v.TalukaId, t.Name as TalukaName,
                d.Name as DistrictName, s.Name as StateName, c.Name as CountryName, v.CreatedAt
         FROM Villages v
         JOIN Talukas t ON v.TalukaId = t.Id
         JOIN Districts d ON t.DistrictId = d.Id
         JOIN States s ON d.StateId = s.Id
         JOIN Countries c ON s.CountryId = c.Id
         ORDER BY v.Name ASC`
      );
      return res.json(
        (result.recordset || []).map((row) => ({
          id: row.Id,
          name: row.Name,
          talukaId: row.TalukaId,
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
      const { name, talukaId } = req.body || {};
      if (!name || !talukaId) {
        return res.status(400).json({ message: 'Unable to create village. Data is incomplete.' });
      }
      try {
        const result = await query(
          'INSERT INTO Villages (Name, TalukaId) OUTPUT INSERTED.Id VALUES (?, ?)',
          [name, talukaId]
        );
        return res.status(201).json({ message: 'Village was created.', id: result.recordset?.[0]?.Id });
      } catch (err) {
        return res.status(500).json({ message: 'Unable to create village.', error: formatSqlError(err) });
      }
    })
  );

  const updateHandler = asyncHandler(async (req, res) => {
    const { id, name, talukaId } = req.body || {};
    if (!id || !name || !talukaId) {
      return res.status(400).json({ message: 'Unable to update village. Data is incomplete.' });
    }
    try {
      await query('UPDATE Villages SET Name = ?, TalukaId = ? WHERE Id = ?', [name, talukaId, id]);
      return res.json({ message: 'Village was updated.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to update village.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/update', updateHandler);
  registerBoth(router, 'put', '/update', updateHandler);

  const deleteHandler = asyncHandler(async (req, res) => {
    const id = req.body?.id ?? req.query?.id;
    if (!id) {
      return res.status(400).json({ message: 'Unable to delete village. Data is incomplete.' });
    }
    try {
      await query('DELETE FROM Villages WHERE Id = ?', [id]);
      return res.json({ message: 'Village was deleted.' });
    } catch (err) {
      return res.status(500).json({ message: 'Unable to delete village.', error: formatSqlError(err) });
    }
  });
  registerBoth(router, 'post', '/delete', deleteHandler);
  registerBoth(router, 'delete', '/delete', deleteHandler);

  return router;
}

module.exports = {
  createCountryRouter,
  createStateRouter,
  createDistrictRouter,
  createTalukaRouter,
  createVillageRouter
};
