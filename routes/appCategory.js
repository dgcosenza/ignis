const express = require('express');
const router = express.Router();

const { auth, requireAuth } = require('../middleware');

const {
  createAppCategory,
  getAllAppCategories,
  getSingleAppCategory,
  updateAppCategory,
  deleteAppCategory,
  reorderAppCategories,
} = require('../controllers/appCategories');

router
  .route('/')
  .post(auth, requireAuth, createAppCategory)
  .get(auth, getAllAppCategories);

router.route('/update/order').put(auth, requireAuth, reorderAppCategories);
router.route('/0/reorder').put(auth, requireAuth, reorderAppCategories);

router
  .route('/:id')
  .get(auth, getSingleAppCategory)
  .put(auth, requireAuth, updateAppCategory)
  .delete(auth, requireAuth, deleteAppCategory);

module.exports = router;
