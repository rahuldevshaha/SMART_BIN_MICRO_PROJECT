const router = require('express').Router();
const controller = require('../controllers/settings');
router.get('/',controller.get);
router.patch('/',controller.update);
module.exports = router;
