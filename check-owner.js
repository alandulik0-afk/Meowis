const { db } = require('./server');
try {
 const row=db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get();
 console.log(row?'exists':'missing');
} finally { db.close(); }
