const express = require('express');
const jwt = require('jsonwebtoken');
const Analysis = require('../models/Analysis');
const router = express.Router();

// Middleware to verify JWT token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access token required'
    });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({
        success: false,
        message: 'Invalid or expired token'
      });
    }
    req.user = user;
    next();
  });
};

// Get user's analysis history
router.get('/history', authenticateToken, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const analyses = await Analysis.find({ userId: req.user.userId })
      .select('-previousCourseText -nextCourseText') // Exclude full syllabus text for list view
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Analysis.countDocuments({ userId: req.user.userId });

    res.json({
      success: true,
      message: 'Analysis history retrieved successfully',
      data: {
        analyses,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(total / limit),
          totalAnalyses: total,
          hasNextPage: page < Math.ceil(total / limit),
          hasPrevPage: page > 1
        }
      }
    });
  } catch (error) {
    console.error('History retrieval error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while retrieving history'
    });
  }
});

// Get specific analysis details
router.get('/history/:analysisId', authenticateToken, async (req, res) => {
  try {
    const { analysisId } = req.params;

    const analysis = await Analysis.findOne({
      _id: analysisId,
      userId: req.user.userId
    });

    if (!analysis) {
      return res.status(404).json({
        success: false,
        message: 'Analysis not found'
      });
    }

    res.json({
      success: true,
      message: 'Analysis retrieved successfully',
      data: analysis
    });
  } catch (error) {
    console.error('Analysis retrieval error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while retrieving analysis'
    });
  }
});

// Delete analysis
router.delete('/history/:analysisId', authenticateToken, async (req, res) => {
  try {
    const { analysisId } = req.params;

    const analysis = await Analysis.findOneAndDelete({
      _id: analysisId,
      userId: req.user.userId
    });

    if (!analysis) {
      return res.status(404).json({
        success: false,
        message: 'Analysis not found'
      });
    }

    res.json({
      success: true,
      message: 'Analysis deleted successfully'
    });
  } catch (error) {
    console.error('Analysis deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting analysis'
    });
  }
});

module.exports = router;
