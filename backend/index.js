import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { sendSMS } from './smsService.js';


dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

// Simple request logger
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  next();
});

// Initialize Supabase Client
let supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('CRITICAL ERROR: SUPABASE_URL and SUPABASE_ANON_KEY must be set in environmental variables!');
}

// Self-healing: Strip trailing PostgREST path suffix or slashes if accidentally included in Vercel configuration
if (supabaseUrl.endsWith('/rest/v1/')) {
  supabaseUrl = supabaseUrl.slice(0, -9);
} else if (supabaseUrl.endsWith('/rest/v1')) {
  supabaseUrl = supabaseUrl.slice(0, -8);
}
if (supabaseUrl.endsWith('/')) {
  supabaseUrl = supabaseUrl.slice(0, -1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Email Transporter
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Verify email connection at startup
transporter.verify((error) => {
  if (error) {
    console.error('❌ Email transporter error:', error.message);
  } else {
    console.log('✅ Email transporter is ready to send messages');
  }
});

async function sendWelcomeEmail(studentName, studentEmail) {
  if (!studentEmail) {
    console.log('⚠️  Skipping welcome email: No student email address provided.');
    return;
  }
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.log('⚠️  Skipping welcome email: EMAIL_USER or EMAIL_PASS not set in .env');
    return;
  }

  const appUrl = process.env.APP_URL || 'http://localhost:5173';

  const mailOptions = {
    from: `"EduFees" <${process.env.EMAIL_USER}>`,
    to: studentEmail,
    subject: '🎉 Welcome to EduFees!',
    text: `Hi ${studentName},\n\nYou have been successfully enrolled in our system by your teacher.\n\nYou can now log in to EduFees to track your fee payments here: ${appUrl}\n\nBest regards,\nEduFees Team`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#4f46e5;padding:24px;text-align:center">
          <h1 style="color:white;margin:0;font-size:22px">Welcome to EduFees!</h1>
        </div>
        <div style="padding:24px">
          <p style="font-size:16px;color:#334155">Hi <strong>${studentName}</strong>,</p>
          <p style="color:#475569">You have been successfully enrolled in our system by your teacher.</p>
          <p style="color:#475569">You can now track your fee payments by logging into the portal:</p>
          
          <div style="text-align:center;margin:30px 0">
            <a href="${appUrl}" style="background:#4f46e5;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:bold;display:inline-block">
              Open EduFees App
            </a>
          </div>

          <div style="background:#f1f5f9;border-radius:8px;padding:16px;margin-top:16px">
            <p style="margin:0;color:#64748b;font-size:13px">📱 Login with your registered mobile number.</p>
            <p style="margin:4px 0 0 0;color:#64748b;font-size:12px;word-break:break-all">${appUrl}</p>
          </div>
          <p style="margin-top:24px;color:#94a3b8;font-size:13px">Best regards,<br/><strong>EduFees Team</strong></p>
        </div>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`✅ Welcome email sent to ${studentEmail} [MessageId: ${info.messageId}]`);
  } catch (error) {
    console.error(`❌ Failed to send email to ${studentEmail}:`, error.message);
  }
}

// Health & Database Keep-Alive Diagnostics Endpoint
app.get('/api/health', async (req, res) => {
  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_ANON_KEY || '';

  let dbConnected = false;
  let dbLatencyMs = null;
  let dbError = null;

  if (!url || !key) {
    dbError = 'SUPABASE_URL or SUPABASE_ANON_KEY is missing';
  } else {
    const startTime = Date.now();
    try {
      const { error } = await supabase
        .from('batches')
        .select('id')
        .limit(1);

      dbLatencyMs = Date.now() - startTime;
      if (error) {
        dbError = error.message;
      } else {
        dbConnected = true;
      }
    } catch (err) {
      dbLatencyMs = Date.now() - startTime;
      dbError = err.message || 'Unknown database error';
    }
  }

  res.set('Cache-Control', 'no-store');
  res.status(dbConnected ? 200 : 503).json({
    status: dbConnected ? 'ok' : 'error',
    timestamp: new Date().toISOString(),
    database: {
      connected: dbConnected,
      latencyMs: dbLatencyMs,
      error: dbError
    },
    env: {
      SUPABASE_URL: {
        set: !!url,
        length: url.length,
        prefix: url.substring(0, 15),
        suffix: url.substring(url.length - 5),
        hasSpaces: /\s/.test(url),
        hasCarriageReturn: /\r/.test(url),
        hasNewline: /\n/.test(url)
      },
      SUPABASE_ANON_KEY: {
        set: !!key,
        length: key.length,
        prefix: key.substring(0, 15),
        suffix: key.substring(key.length - 15),
        hasSpaces: /\s/.test(key),
        hasCarriageReturn: /\r/.test(key),
        hasNewline: /\n/.test(key)
      },
      EMAIL_USER_SET: !!process.env.EMAIL_USER,
      EMAIL_PASS_SET: !!process.env.EMAIL_PASS ? 'SET (length: ' + process.env.EMAIL_PASS.length + ')' : 'NOT SET',
      TEACHER_PASSWORD_SET: !!process.env.TEACHER_PASSWORD,
      APP_URL: process.env.APP_URL || 'not set',
      NODE_ENV: process.env.NODE_ENV || 'not set'
    }
  });
});

// Authentication API
app.post('/api/auth/login', async (req, res) => {
  const { role, password, mobile } = req.body;

  try {
    if (role === 'teacher') {
      const storedPassword = process.env.TEACHER_PASSWORD || 'teacher123';
      if (password === storedPassword) {
        return res.json({
          success: true,
          role: 'teacher',
          userId: 'teacher',
          token: 'teacher-session-token'
        });
      } else {
        return res.status(401).json({ success: false, message: 'Incorrect password' });
      }
    }

    if (role === 'student') {
      const { data, error } = await supabase
        .from('students')
        .select('*')
        .eq('mobile', mobile)
        .single();

      if (error || !data) {
        return res.status(404).json({ success: false, message: 'No student found with this mobile number' });
      }

      return res.json({
        success: true,
        role: 'student',
        userId: data.id,
        studentMobile: data.mobile,
        studentName: data.name
      });
    }

    return res.status(400).json({ success: false, message: 'Invalid role' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// BATCHES ENDPOINTS
app.get('/api/batches', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('batches')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/batches', async (req, res) => {
  const { name, subject, schedule, monthlyFee, feeType, startMonth, startYear } = req.body;
  const isFull = feeType === 'full';
  const rawSchedule = schedule ? schedule.replace(/\[FULL\]\s*/g, '') : '';
  const dbSchedule = isFull ? `[FULL] ${rawSchedule}`.trim() : rawSchedule;

  try {
    const { data, error } = await supabase
      .from('batches')
      .insert([{
        name,
        subject,
        schedule: dbSchedule,
        monthly_fee: monthlyFee,
        start_month: startMonth,
        start_year: startYear,
      }])
      .select()
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/batches/:id', async (req, res) => {
  const { id } = req.params;
  const { name, subject, schedule, monthlyFee, feeType, startMonth, startYear } = req.body;
  const isFull = feeType === 'full';
  const rawSchedule = schedule ? schedule.replace(/\[FULL\]\s*/g, '') : '';
  const dbSchedule = isFull ? `[FULL] ${rawSchedule}`.trim() : rawSchedule;

  try {
    const { data, error } = await supabase
      .from('batches')
      .update({
        name,
        subject,
        schedule: dbSchedule,
        monthly_fee: monthlyFee,
        start_month: startMonth,
        start_year: startYear,
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/batches/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { error } = await supabase
      .from('batches')
      .delete()
      .eq('id', id);

    if (error) throw error;
    res.json({ success: true, message: 'Batch deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// STUDENTS ENDPOINTS
app.get('/api/students', async (req, res) => {
  try {
    const { data: students, error: studentErr } = await supabase
      .from('students')
      .select('*')
      .order('join_date', { ascending: false });

    if (studentErr) throw studentErr;

    // Fetch all multi-batch enrollments
    const { data: enrollments } = await supabase
      .from('student_batches')
      .select('*');

    // Attach student_batches to each student
    const result = students.map(student => {
      const studentEnrolled = enrollments ? enrollments.filter(e => e.student_id === student.id) : [];
      
      // Fallback for legacy data if student_batches is empty for this student but student.batch_id exists
      let finalBatches = studentEnrolled;
      if (finalBatches.length === 0 && student.batch_id) {
        finalBatches = [{
          student_id: student.id,
          batch_id: student.batch_id,
          discount: student.discount || 0,
          final_fee: student.final_fee || 0
        }];
      }

      return {
        ...student,
        student_batches: finalBatches,
        // Keep legacy batch_id fallback for components expecting primary batch
        batch_id: student.batch_id || (finalBatches[0] ? finalBatches[0].batch_id : null)
      };
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/students', async (req, res) => {
  const { name, mobile, email, address, batchId, discount, finalFee, batches } = req.body;
  try {
    // Determine primary batch for backwards compatibility columns
    const hasBatchesField = Array.isArray(batches);
    const batchList = hasBatchesField ? batches : (batchId ? [{ batchId, discount, finalFee }] : []);
    const primaryBatch = batchList[0] || {};

    const { data: student, error } = await supabase
      .from('students')
      .insert([{
        name,
        mobile,
        email,
        address,
        batch_id: primaryBatch.batchId || primaryBatch.batch_id || (hasBatchesField ? null : batchId) || null,
        discount: primaryBatch.discount !== undefined ? primaryBatch.discount : (hasBatchesField ? 0 : (discount || 0)),
        final_fee: primaryBatch.finalFee !== undefined ? primaryBatch.finalFee : (hasBatchesField ? 0 : (finalFee || 0))
      }])
      .select()
      .single();

    if (error) throw error;

    // Save multi-batch enrollments into student_batches
    const enrollmentsToInsert = batchList
      .filter(b => (b.batchId || b.batch_id))
      .map(b => ({
        student_id: student.id,
        batch_id: b.batchId || b.batch_id,
        discount: Number(b.discount || 0),
        final_fee: Number(b.finalFee !== undefined ? b.finalFee : (b.final_fee || 0))
      }));

    if (enrollmentsToInsert.length > 0) {
      const { error: insertErr } = await supabase
        .from('student_batches')
        .insert(enrollmentsToInsert);
      
      if (insertErr) {
        console.error('Warning: Error inserting student_batches enrollments:', insertErr.message);
      }
    }

    // Fetch complete updated student structure
    const { data: enrollments } = await supabase.from('student_batches').select('*').eq('student_id', student.id);
    const responseData = {
      ...student,
      student_batches: enrollments || enrollmentsToInsert
    };

    // Send welcome email (asynchronously)
    if (student && student.email) {
      await sendWelcomeEmail(student.name, student.email);
    }

    res.status(201).json(responseData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/students/:id', async (req, res) => {
  const { id } = req.params;
  const { name, mobile, email, address, batchId, discount, finalFee, batches } = req.body;
  try {
    const hasBatchesField = Array.isArray(batches);
    const batchList = hasBatchesField ? batches : (batchId ? [{ batchId, discount, finalFee }] : []);
    const primaryBatch = batchList[0] || {};

    const { data: student, error } = await supabase
      .from('students')
      .update({
        name,
        mobile,
        email,
        address,
        batch_id: primaryBatch.batchId || primaryBatch.batch_id || (hasBatchesField ? null : batchId) || null,
        discount: primaryBatch.discount !== undefined ? primaryBatch.discount : (hasBatchesField ? 0 : (discount || 0)),
        final_fee: primaryBatch.finalFee !== undefined ? primaryBatch.finalFee : (hasBatchesField ? 0 : (finalFee || 0))
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Sync multi-batch enrollments in student_batches
    const enrollmentsToInsert = batchList
      .filter(b => (b.batchId || b.batch_id))
      .map(b => ({
        student_id: id,
        batch_id: b.batchId || b.batch_id,
        discount: Number(b.discount || 0),
        final_fee: Number(b.finalFee !== undefined ? b.finalFee : (b.final_fee || 0))
      }));

    // Delete existing and re-insert
    await supabase.from('student_batches').delete().eq('student_id', id);

    if (enrollmentsToInsert.length > 0) {
      await supabase.from('student_batches').insert(enrollmentsToInsert);
    }

    const { data: enrollments } = await supabase.from('student_batches').select('*').eq('student_id', id);

    res.json({
      ...student,
      student_batches: enrollments || enrollmentsToInsert
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/students/:id', async (req, res) => {
  const { id } = req.params;
  try {
    // Delete student_batches first if foreign key constraints require it
    await supabase.from('student_batches').delete().eq('student_id', id);

    const { error } = await supabase
      .from('students')
      .delete()
      .eq('id', id);

    if (error) throw error;
    res.json({ success: true, message: 'Student deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// FEES ENDPOINTS
app.get('/api/fees', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('fees_records')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/fees', async (req, res) => {
  const { studentId, batchId, month, year, amount, status, paymentMethod } = req.body;
  try {
    const { data, error } = await supabase
      .from('fees_records')
      .insert([{
        student_id: studentId,
        batch_id: batchId,
        month,
        year,
        amount,
        status,
        paid_date: status === 'paid' ? new Date().toISOString() : null,
        payment_method: status === 'paid' ? paymentMethod : null
      }])
      .select()
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/fees/:id', async (req, res) => {
  const { id } = req.params;
  const { status, paymentMethod } = req.body;
  try {
    const { data, error } = await supabase
      .from('fees_records')
      .update({
        status,
        paid_date: status === 'paid' ? new Date().toISOString() : null,
        payment_method: status === 'paid' ? paymentMethod : null
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/fees/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { error } = await supabase
      .from('fees_records')
      .delete()
      .eq('id', id);

    if (error) throw error;
    res.json({ success: true, message: 'Fee record deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── SMS DUES CALCULATION HELPER ──────────────────────────────────────────────

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

async function calculatePendingBalances(specificStudentId = null) {
  // Fetch active students
  let studentQuery = supabase.from('students').select('*');
  if (specificStudentId) {
    studentQuery = studentQuery.eq('id', specificStudentId);
  }
  const { data: students, error: studentErr } = await studentQuery;
  if (studentErr) throw studentErr;

  // Fetch batches
  const { data: batches, error: batchErr } = await supabase.from('batches').select('*');
  if (batchErr) throw batchErr;

  // Fetch student_batches enrollments
  const { data: enrollments } = await supabase.from('student_batches').select('*');

  // Fetch all fees records
  const { data: fees, error: feeErr } = await supabase.from('fees_records').select('*');
  if (feeErr) throw feeErr;

  const now = new Date();
  const currentMonthIdx = now.getMonth(); // 0-11
  const currentYear = now.getFullYear();

  const pendingStudentsList = [];

  students.forEach(student => {
    // Exclude demo students to avoid spamming or fake records
    const demoMobiles = ['9876543210', '9876543211', '9876543212', '9876543213', '9876543214'];
    const demoNames = ['Rahul Sharma', 'Priya Patel', 'Amit Kumar', 'Sneha Gupta', 'Vikram Singh', 'Test Student Pro', 'Test Student'];
    if (demoMobiles.includes(student.mobile) || demoNames.includes(student.name)) {
      return;
    }

    // Get enrollments for this student
    let studentEnrollments = enrollments ? enrollments.filter(e => e.student_id === student.id) : [];
    if (studentEnrollments.length === 0 && student.batch_id) {
      studentEnrollments = [{
        student_id: student.id,
        batch_id: student.batch_id,
        discount: student.discount || 0,
        final_fee: student.final_fee || 0
      }];
    }

    if (studentEnrollments.length === 0) return;

    let totalPendingAmount = 0;

    studentEnrollments.forEach(enrollment => {
      const batch = batches.find(b => b.id === enrollment.batch_id);
      if (!batch) return;

      const targetAmount = Number(enrollment.final_fee !== undefined && enrollment.final_fee !== null ? enrollment.final_fee : (batch.monthly_fee || 0));

      const isFullFee = batch.fee_type === 'full' || (batch.schedule && batch.schedule.includes('[FULL]'));

      if (isFullFee) {
        // Full Course Fee / Installment model: Dues = Total Batch Fee - Total Paid Payments
        const records = fees.filter(f =>
          f.student_id === student.id &&
          (f.batch_id ? f.batch_id === batch.id : true)
        );

        const paidSum = records
          .filter(f => f.status === 'paid')
          .reduce((sum, f) => sum + Number(f.amount), 0);

        const pendingBalance = targetAmount - paidSum;
        if (pendingBalance > 0) {
          totalPendingAmount += pendingBalance;
        }
      } else {
        // Monthly Recurring model
        let iterMonth = MONTHS.indexOf(batch.start_month);
        let iterYear = Number(batch.start_year || currentYear);

        if (iterMonth < 0 || !iterYear) {
          const joinDate = new Date(student.join_date || student.created_at);
          iterMonth = joinDate.getMonth();
          iterYear = joinDate.getFullYear();
        }

        while (iterYear < currentYear || (iterYear === currentYear && iterMonth <= currentMonthIdx)) {
          const monthName = MONTHS[iterMonth];

          const records = fees.filter(f => 
            f.student_id === student.id &&
            (f.batch_id ? f.batch_id === batch.id : true) &&
            f.month === monthName &&
            f.year === iterYear
          );

          const paidSum = records
            .filter(f => f.status === 'paid')
            .reduce((sum, f) => sum + Number(f.amount), 0);

          const pendingBalance = targetAmount - paidSum;
          if (pendingBalance > 0) {
            totalPendingAmount += pendingBalance;
          }

          iterMonth++;
          if (iterMonth > 11) {
            iterMonth = 0;
            iterYear++;
          }
        }
      }
    });

    // Only add to pending if the balance is strictly greater than 0
    if (totalPendingAmount > 0) {
      pendingStudentsList.push({
        id: student.id,
        name: student.name,
        mobile: student.mobile,
        email: student.email || '',
        pendingAmount: totalPendingAmount
      });
    }
  });

  return pendingStudentsList;
}

// ── SMS ENDPOINTS ────────────────────────────────────────────────────────────

// 1. Manual trigger endpoint (for specific student or bulk all students)
app.post('/api/sms/send-pending-manual', async (req, res) => {
  const { studentId } = req.body || {};
  try {
    const pendingStudents = await calculatePendingBalances(studentId);
    
    if (pendingStudents.length === 0) {
      return res.json({
        success: true,
        message: studentId ? 'Student has 0 pending dues. No SMS was sent.' : 'No students have outstanding pending balances. 0 SMS sent.',
        sentCount: 0,
        results: []
      });
    }

    const results = [];
    for (const student of pendingStudents) {
      const result = await sendSMS({
        to: student.mobile,
        studentName: student.name,
        amount: student.pendingAmount,
        email: student.email
      });
      results.push({
        studentId: student.id,
        name: student.name,
        mobile: student.mobile,
        amount: student.pendingAmount,
        success: result.success,
        provider: result.provider,
        error: result.error || null
      });
    }

    const successfulSends = results.filter(r => r.success).length;

    res.json({
      success: true,
      message: `Successfully processed reminders. Sent ${successfulSends}/${results.length} SMS.`,
      sentCount: successfulSends,
      results
    });
  } catch (error) {
    console.error('Error in sending manual SMS:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// 2. Cron scheduled endpoint (receives request from Vercel Cron at month end)
app.all('/api/cron/send-monthly-pending', async (req, res) => {
  const reqSecret = req.query.secret || req.body?.secret || req.headers['x-cron-secret'];
  const cronSecret = process.env.CRON_SECRET || 'super_secret_cron_token_123';

  // Security guard to prevent unauthorized trigger of SMS bulk runs
  if (reqSecret !== cronSecret) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Invalid CRON_SECRET.' });
  }

  try {
    console.log('[CRON JOB] Starting monthly pending dues SMS dispatch run...');
    const pendingStudents = await calculatePendingBalances();

    if (pendingStudents.length === 0) {
      console.log('[CRON JOB] 0 students with outstanding dues. No SMS sent.');
      return res.json({
        success: true,
        message: 'Completed cron run. No students with outstanding balances.',
        sentCount: 0
      });
    }

    const results = [];
    for (const student of pendingStudents) {
      const result = await sendSMS({
        to: student.mobile,
        studentName: student.name,
        amount: student.pendingAmount,
        email: student.email
      });
      results.push({
        studentId: student.id,
        name: student.name,
        success: result.success
      });
    }

    const successfulSends = results.filter(r => r.success).length;
    console.log(`[CRON JOB] Monthly dispatch complete. Sent ${successfulSends}/${results.length} SMS successfully.`);

    res.json({
      success: true,
      message: `Monthly Cron dispatch finished. Sent ${successfulSends} SMS reminders.`,
      sentCount: successfulSends
    });
  } catch (error) {
    console.error('[CRON JOB] Error in monthly cron run:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// START SERVER
if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`EduFees Node.js backend is running on http://localhost:${PORT}`);
  });
}

export default app;
