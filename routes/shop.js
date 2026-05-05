import crypto from 'node:crypto'
import express from 'express'
import { Appointment } from '../models/Appointment.js'
import { Barber } from '../models/Barber.js'
import { Service } from '../models/Service.js'
import { ShopSchedule } from '../models/ShopSchedule.js'
import { defaultScheduleRows } from '../data/defaultSchedule.js'

const STATUSES = ['Booked', 'Checked In']
const PATCH_STATUS = [...STATUSES, 'Completed', 'Cancelled'] // last two => delete row

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

function padTime(s) {
  const m = String(s ?? '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Math.min(23, Math.max(0, parseInt(m[1], 10)))
  const min = Math.min(59, Math.max(0, parseInt(m[2], 10)))
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

function legacyRowToNew(r) {
  const hRaw = String(r.hours ?? '')
  const closed = /closed/i.test(hRaw)
  if (closed) {
    return {
      closed: true,
      open: '',
      close: '',
      note: String(r.note ?? '').slice(0, 200),
    }
  }
  const pair = hRaw.match(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/)
  const open = (pair && padTime(pair[1])) || '09:00'
  const close = (pair && padTime(pair[2])) || '18:00'
  return {
    closed: false,
    open,
    close,
    note: String(r.note ?? '').slice(0, 200),
  }
}

function normalizeStoredRows(raw) {
  if (!Array.isArray(raw) || raw.length !== 7) return defaultScheduleRows
  if (raw[0] && typeof raw[0].hours === 'string') {
    return raw.map(legacyRowToNew)
  }
  return raw.map((r) => {
    const closed = Boolean(r.closed)
    let open = padTime(r.open) || ''
    let close = padTime(r.close) || ''
    if (!closed) {
      if (!open) open = '09:00'
      if (!close) close = '18:00'
    } else {
      open = ''
      close = ''
    }
    return {
      closed,
      open,
      close,
      note: String(r.note ?? '').slice(0, 200),
    }
  })
}

function cleanIncomingRow(r) {
  const closed = Boolean(r?.closed)
  if (closed) {
    return {
      closed: true,
      open: '',
      close: '',
      note: String(r?.note ?? '').trim().slice(0, 200),
    }
  }
  let open = padTime(r?.open) || '09:00'
  let close = padTime(r?.close) || '18:00'
  if (!TIME_RE.test(open)) open = '09:00'
  if (!TIME_RE.test(close)) close = '18:00'
  return {
    closed: false,
    open,
    close,
    note: String(r?.note ?? '').trim().slice(0, 200),
  }
}

function newPublicId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`
}

function mapService(doc) {
  const o = doc.toObject ? doc.toObject() : doc
  return {
    id: o.id,
    name: o.name,
    priceEuros: o.priceEuros,
    durationMins: o.durationMins,
    category: o.category,
  }
}

function mapBarber(doc) {
  const o = doc.toObject ? doc.toObject() : doc
  return {
    id: o.id,
    name: o.name,
    active: o.active !== false,
    sortOrder: typeof o.sortOrder === 'number' ? o.sortOrder : 0,
  }
}

function mapAppointment(doc) {
  const o = doc.toObject ? doc.toObject() : doc
  return {
    id: o.id,
    customerName: o.customerName,
    serviceName: o.serviceName,
    time24h: o.time24h,
    status: o.status,
    dateISO: o.dateISO || undefined,
    email: o.email || undefined,
    phone: o.phone || undefined,
    barberId: o.barberId || undefined,
    barberName: o.barberName || undefined,
  }
}

export function registerShopRoutes(app, { requireAuth }) {
  const r = express.Router()

  r.get('/schedule', async (_req, res) => {
    try {
      const doc = await ShopSchedule.findOne({ id: 'shop-schedule' }).lean()
      const rows = doc?.rows?.length === 7 ? normalizeStoredRows(doc.rows) : defaultScheduleRows
      res.json({ rows })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load schedule' })
    }
  })

  r.patch('/admin/schedule', requireAuth, async (req, res) => {
    try {
      const rows = req.body?.rows
      if (!Array.isArray(rows) || rows.length !== 7) {
        return res.status(400).json({ error: 'Send exactly 7 rows (one per weekday).' })
      }
      const cleaned = rows.map((r) => cleanIncomingRow(r))
      for (const row of cleaned) {
        if (!row.closed && (!TIME_RE.test(row.open) || !TIME_RE.test(row.close))) {
          return res.status(400).json({
            error: 'When open, use valid 24h times (HH:mm) for start and end.',
          })
        }
      }
      const doc = await ShopSchedule.findOneAndUpdate(
        { id: 'shop-schedule' },
        { id: 'shop-schedule', rows: cleaned },
        { upsert: true, new: true, runValidators: true },
      )
      res.json({ rows: normalizeStoredRows(doc.rows) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to save schedule' })
    }
  })

  r.get('/services', async (_req, res) => {
    try {
      const docs = await Service.find().sort({ name: 1 }).lean()
      res.json({
        services: docs.map((d) => ({
          id: d.id,
          name: d.name,
          priceEuros: d.priceEuros,
          durationMins: d.durationMins,
          category: d.category,
        })),
      })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load services' })
    }
  })

  r.get('/barbers', async (_req, res) => {
    try {
      const docs = await Barber.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean()
      res.json({ barbers: docs.map((d) => mapBarber(d)) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load barbers' })
    }
  })

  r.get('/admin/barbers', requireAuth, async (_req, res) => {
    try {
      const docs = await Barber.find().sort({ sortOrder: 1, name: 1 }).lean()
      res.json({ barbers: docs.map((d) => mapBarber(d)) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load barbers' })
    }
  })

  r.post('/admin/barbers', requireAuth, async (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim()
      if (!name) {
        return res.status(400).json({ error: 'Barber name is required.' })
      }
      const top = await Barber.findOne()
        .sort({ sortOrder: -1 })
        .select('sortOrder')
        .lean()
      const sortOrder =
        typeof top?.sortOrder === 'number' ? top.sortOrder + 1 : 0
      const id = newPublicId('brb')
      const doc = await Barber.create({
        id,
        name,
        active: true,
        sortOrder,
      })
      res.status(201).json({ barber: mapBarber(doc) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to create barber' })
    }
  })

  r.patch('/admin/barbers/:id', requireAuth, async (req, res) => {
    try {
      const { id } = req.params
      const patch = {}
      if (req.body.name !== undefined) {
        const n = String(req.body.name).trim()
        if (!n) return res.status(400).json({ error: 'Name cannot be empty.' })
        patch.name = n
      }
      if (req.body.active !== undefined) {
        patch.active = Boolean(req.body.active)
      }
      if (req.body.sortOrder !== undefined) {
        const n = Number(req.body.sortOrder)
        if (Number.isFinite(n)) patch.sortOrder = n
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'No valid fields to update.' })
      }
      const doc = await Barber.findOneAndUpdate({ id }, patch, {
        new: true,
        runValidators: true,
      })
      if (!doc) return res.status(404).json({ error: 'Not found' })
      res.json({ barber: mapBarber(doc) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to update barber' })
    }
  })

  r.get('/availability', async (req, res) => {
    try {
      const dateISO = String(req.query.dateISO ?? '').trim()
      const barberId = String(req.query.barberId ?? '').trim()
      if (!dateISO || !barberId) {
        return res.status(400).json({ error: 'dateISO and barberId are required.' })
      }
      const rows = await Appointment.find({
        dateISO,
        barberId,
        status: { $in: ['Booked', 'Checked In'] },
      })
        .select('time24h')
        .lean()
      const bookedSlots = rows.map((r) => r.time24h).filter(Boolean)
      res.json({ bookedSlots })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load availability' })
    }
  })

  r.get('/appointments', requireAuth, async (_req, res) => {
    try {
      const docs = await Appointment.find().sort({ dateISO: -1, time24h: 1 }).lean()
      res.json({
        appointments: docs.map((d) => mapAppointment(d)),
      })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to load appointments' })
    }
  })

  r.post('/appointments', async (req, res) => {
    try {
      const customerName = String(req.body?.customerName ?? '').trim()
      const serviceName = String(req.body?.serviceName ?? '').trim()
      const time24h = String(req.body?.time24h ?? '').trim()
      const dateISO = String(req.body?.dateISO ?? '').trim()
      const barberId = String(req.body?.barberId ?? '').trim()
      const email = String(req.body?.email ?? '').trim() || undefined
      const phone = String(req.body?.phone ?? '').trim() || undefined
      if (!customerName || !serviceName || !time24h || !dateISO || !barberId) {
        return res.status(400).json({ error: 'Missing required fields (including barber).' })
      }

      const barber = await Barber.findOne({ id: barberId, active: true }).lean()
      if (!barber) {
        return res.status(400).json({ error: 'Invalid or inactive barber.' })
      }

      const clash = await Appointment.findOne({
        dateISO,
        time24h,
        barberId,
        status: { $in: ['Booked', 'Checked In'] },
      }).lean()
      if (clash) {
        return res.status(409).json({
          error:
            'This time is no longer available for the selected barber. Please pick another slot or barber.',
        })
      }

      const id = newPublicId('apt')
      const doc = await Appointment.create({
        id,
        customerName,
        serviceName,
        time24h,
        status: 'Booked',
        dateISO,
        email,
        phone,
        barberId,
        barberName: barber.name,
      })
      res.status(201).json({ appointment: mapAppointment(doc) })
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({
          error:
            'This time is no longer available for the selected barber. Please pick another slot or barber.',
        })
      }
      console.error(err)
      res.status(500).json({ error: 'Failed to create appointment' })
    }
  })

  r.patch('/appointments/:id', requireAuth, async (req, res) => {
    try {
      const { id } = req.params
      if (req.body.status === undefined) {
        return res.status(400).json({ error: 'Only status updates are supported.' })
      }
      const status = String(req.body.status)
      if (!PATCH_STATUS.includes(status)) {
        return res.status(400).json({ error: 'Invalid status.' })
      }
      if (status === 'Completed' || status === 'Cancelled') {
        const removed = await Appointment.findOneAndDelete({ id })
        if (!removed) return res.status(404).json({ error: 'Not found' })
        return res.json({ ok: true, deleted: true, id: removed.id })
      }
      const doc = await Appointment.findOneAndUpdate(
        { id },
        { status },
        { new: true, runValidators: true },
      )
      if (!doc) return res.status(404).json({ error: 'Not found' })
      res.json({ appointment: mapAppointment(doc) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to update appointment' })
    }
  })

  r.post('/services', requireAuth, async (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim()
      const priceEuros = Number(req.body?.priceEuros)
      const durationMins = Number(req.body?.durationMins)
      const category = req.body?.category
      if (!name || !Number.isFinite(priceEuros) || !Number.isFinite(durationMins)) {
        return res.status(400).json({ error: 'Invalid service payload.' })
      }
      if (!['Hair', 'Beard', 'VIP'].includes(category)) {
        return res.status(400).json({ error: 'Invalid category.' })
      }
      const sid = newPublicId('svc')
      const doc = await Service.create({
        id: sid,
        name,
        priceEuros,
        durationMins,
        category,
      })
      res.status(201).json({ service: mapService(doc) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to create service' })
    }
  })

  r.patch('/services/:id', requireAuth, async (req, res) => {
    try {
      const { id } = req.params
      const patch = {}
      if (req.body.name !== undefined) patch.name = String(req.body.name).trim()
      if (req.body.priceEuros !== undefined)
        patch.priceEuros = Number(req.body.priceEuros)
      if (req.body.durationMins !== undefined)
        patch.durationMins = Number(req.body.durationMins)
      if (req.body.category !== undefined) {
        if (!['Hair', 'Beard', 'VIP'].includes(req.body.category)) {
          return res.status(400).json({ error: 'Invalid category.' })
        }
        patch.category = req.body.category
      }
      const doc = await Service.findOneAndUpdate({ id }, patch, {
        new: true,
        runValidators: true,
      })
      if (!doc) return res.status(404).json({ error: 'Not found' })
      res.json({ service: mapService(doc) })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to update service' })
    }
  })

  r.delete('/services/:id', requireAuth, async (req, res) => {
    try {
      const { id } = req.params
      const del = await Service.deleteOne({ id })
      if (del.deletedCount === 0) return res.status(404).json({ error: 'Not found' })
      res.json({ ok: true })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Failed to delete service' })
    }
  })

  app.use('/api', r)
}
