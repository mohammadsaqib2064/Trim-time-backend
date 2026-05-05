import mongoose from 'mongoose'

const appointmentSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    customerName: { type: String, required: true, trim: true },
    serviceName: { type: String, required: true, trim: true },
    time24h: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ['Booked', 'Checked In'],
      default: 'Booked',
    },
    dateISO: { type: String },
    email: { type: String, trim: true },
    phone: { type: String, trim: true },
    barberId: { type: String, trim: true, index: true },
    barberName: { type: String, trim: true },
  },
  { timestamps: true },
)

// no double-book: same barber + date + time only while Booked or Checked In
appointmentSchema.index(
  { dateISO: 1, time24h: 1, barberId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['Booked', 'Checked In'] },
      barberId: { $exists: true, $type: 'string', $gt: '' },
    },
  },
)

export const Appointment =
  mongoose.models.Appointment ||
  mongoose.model('Appointment', appointmentSchema)
