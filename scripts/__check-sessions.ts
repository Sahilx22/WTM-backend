import { db } from '../src/db/index.js'

const rows = await db.selectFrom('whatsapp_sessions').selectAll().execute()
console.log('ROWS:', rows.length)
console.log(JSON.stringify(rows, null, 2))
process.exit(0)
