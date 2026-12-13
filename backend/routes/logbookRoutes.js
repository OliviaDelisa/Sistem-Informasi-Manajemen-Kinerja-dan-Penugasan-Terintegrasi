const express = require('express');
const router = express.Router();
const logbookController = require('../controllers/logbookController');
const { authenticate, authorizeRoles } = require('../middleware/authMiddleware');
const logbookRoles = ['dekan', 'kepalaKantor', 'kasi', 'tendik', 'dosen', 'superadmin'];
const logbookReviewerRoles = ['dekan', 'kepalaKantor', 'kasi', 'tendik', 'dosen'];

router.get('/logbook', logbookController.listLogbooks);
router.get('/logbook/summary', logbookController.getSummary);
router.get('/logbook/worksheet', authenticate, authorizeRoles(...logbookRoles), logbookController.getDailyWorksheet);
router.post('/logbook/worksheet/item', authenticate, authorizeRoles(...logbookRoles), logbookController.saveWorksheetItem);
router.post('/logbook/worksheet/review', authenticate, authorizeRoles(...logbookReviewerRoles), logbookController.reviewDailyWorksheet);
router.get('/logbook/assignments', authenticate, authorizeRoles(...logbookRoles), logbookController.getLogbookAssignments);
router.get('/logbook/committee-mine', authenticate, authorizeRoles(...logbookReviewerRoles), logbookController.getMyCommitteeLogbooks);
router.get('/logbook/committee-review', authenticate, authorizeRoles(...logbookReviewerRoles), logbookController.getCommitteeReviewQueue);
router.post('/logbook/:id/committee-evidence', authenticate, authorizeRoles(...logbookReviewerRoles), logbookController.uploadCommitteeEvidence);
router.get('/logbook/subordinates', logbookController.getSubordinates);
router.get('/logbook/monitoring', authenticate, authorizeRoles('dekan', 'kepalaKantor', 'kasi', 'superadmin'), logbookController.getMonitoringLogbooks);
router.get('/logbook/dekan-assigned', logbookController.getDekanAssignedLogbooks);
router.get('/logbook/subordinate-entries', logbookController.getSubordinateLogbooks);
router.get('/logbook/:id/bukti/:idBukti', logbookController.getLogbookEvidence);
router.get('/logbook/:id', logbookController.getLogbookDetail);
router.post('/logbook', authenticate, authorizeRoles(...logbookRoles), logbookController.createLogbook);
router.post('/logbook/:id/review', authenticate, authorizeRoles(...logbookReviewerRoles), logbookController.reviewSubordinateLogbook);
router.patch('/logbook/:id/validate', authenticate, authorizeRoles('dekan', 'kepalaKantor', 'kasi'), logbookController.validateLogbook);
router.patch('/logbook/:id/revisi', logbookController.submitRevision);

module.exports = router;
