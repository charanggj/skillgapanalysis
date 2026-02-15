const express = require('express');
const { body, validationResult } = require('express-validator');
const jwt = require('jsonwebtoken');
const Analysis = require('../models/Analysis');
const OpenAI = require('openai');
const router = express.Router();

// Initialize OpenAI
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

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

// Analyze syllabi route
router.post('/analyze', authenticateToken, [
  body('previousCourseText').trim().notEmpty().withMessage('Previous course syllabus is required'),
  body('nextCourseText').trim().notEmpty().withMessage('Next course syllabus is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation errors',
        errors: errors.array()
      });
    }

    const { previousCourseText, nextCourseText } = req.body;

    // Create analysis record
    const analysis = new Analysis({
      userId: req.user.userId,
      previousCourseText,
      nextCourseText,
      analysisStatus: 'processing'
    });

    await analysis.save();

    // Prepare the prompt for OpenAI
    const prompt = `As an expert academic advisor, compare these two course syllabi and identify skill gaps.

PREVIOUS COURSE SYLLABUS:
${previousCourseText}

NEXT COURSE SYLLABUS:
${nextCourseText}

Please analyze and provide:
1. Missing topics: Prerequisite knowledge required in the next course but completely absent from the previous course
2. Weak topics: Topics mentioned briefly in previous course but need much more depth for the next course  
3. Moderate topics: Topics covered reasonably well but could use reinforcement

For each category, provide specific topics and brief descriptions.

Then create a structured 24-hour crash study plan to bridge these gaps. Break it down into manageable study sessions with specific topics and time allocations.

Format your response as JSON:
{
  "missingTopics": [{"topic": "topic name", "description": "brief description", "priority": "high/medium/low"}],
  "weakTopics": [{"topic": "topic name", "description": "brief description", "priority": "high/medium/low"}],
  "moderateTopics": [{"topic": "topic name", "description": "brief description", "priority": "high/medium/low"}],
  "studyPlan": "Detailed 24-hour study plan with timeline and specific topics"
}`;

    try {
      // Call OpenAI API
      const completion = await openai.chat.completions.create({
        model: "gpt-4",
        messages: [
          {
            role: "system",
            content: "You are an expert academic advisor specializing in curriculum analysis and skill gap identification. Always respond with valid JSON format."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 2000,
        temperature: 0.7
      });

      const aiResponse = completion.choices[0].message.content;
      
      console.log('OpenAI Response:', aiResponse); // Debug log
      
      // Parse the JSON response
      let analysisResult;
      try {
        // Clean up the response - remove any markdown formatting
        const cleanResponse = aiResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        console.log('Cleaned Response:', cleanResponse); // Debug log
        analysisResult = JSON.parse(cleanResponse);
      } catch (parseError) {
        console.error('JSON Parse Error:', parseError);
        console.error('Raw Response:', aiResponse);
        // If JSON parsing fails, create a basic structure
        analysisResult = {
          missingTopics: [],
          weakTopics: [],
          moderateTopics: [],
          studyPlan: aiResponse
        };
      }

      // Update analysis with results
      analysis.missingTopics = analysisResult.missingTopics || [];
      analysis.weakTopics = analysisResult.weakTopics || [];
      analysis.moderateTopics = analysisResult.moderateTopics || [];
      analysis.studyPlan = analysisResult.studyPlan || aiResponse || 'Study plan generation failed. Please try again.';
      analysis.analysisStatus = 'completed';

      await analysis.save();

      res.json({
        success: true,
        message: 'Analysis completed successfully',
        data: {
          analysisId: analysis._id,
          missingTopics: analysis.missingTopics,
          weakTopics: analysis.weakTopics,
          moderateTopics: analysis.moderateTopics,
          studyPlan: analysis.studyPlan,
          createdAt: analysis.createdAt
        }
      });

    } catch (openaiError) {
      console.error('OpenAI API error:', openaiError);
      
      // Update analysis status to failed
      analysis.analysisStatus = 'failed';
      await analysis.save();

      res.status(500).json({
        success: false,
        message: 'AI analysis failed. Please try again later.'
      });
    }

  } catch (error) {
    console.error('Analysis error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during analysis'
    });
  }
});

module.exports = router;
