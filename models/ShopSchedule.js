import mongoose from 'mongoose'

const scheduleRowSchema = new mongoose.Schema(
  {
    closed: { type: Boolean, required: true },
    open: { type: String, trim: true, default: '' },
    close: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
)

const shopScheduleSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    rows: { type: [scheduleRowSchema], required: true },
  },
  { timestamps: true },
)

export const ShopSchedule =
  mongoose.models.ShopSchedule ||
  mongoose.model('ShopSchedule', shopScheduleSchema)
