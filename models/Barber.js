import mongoose from 'mongoose'

const barberSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
)

export const Barber =
  mongoose.models.Barber || mongoose.model('Barber', barberSchema)
