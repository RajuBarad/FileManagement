const express = require('express');
const {
  createCountryRouter,
  createStateRouter,
  createDistrictRouter,
  createTalukaRouter,
  createVillageRouter
} = require('./locations');
const {
  createChannelRouter,
  createFollowupRouter,
  createScopeOfWorkRouter,
  createClientRouter
} = require('./configMasters');
const invoiceRouter = require('./invoice');
const applicationRouter = require('./application');

const router = express.Router();

router.use('/country', createCountryRouter());
router.use('/state', createStateRouter());
router.use('/district', createDistrictRouter());
router.use('/taluka', createTalukaRouter());
router.use('/village', createVillageRouter());
router.use('/channel', createChannelRouter());
router.use('/followup', createFollowupRouter());
router.use('/scope-of-work', createScopeOfWorkRouter());
router.use('/client', createClientRouter());
router.use('/invoice', invoiceRouter);
router.use('/application', applicationRouter);

module.exports = router;
