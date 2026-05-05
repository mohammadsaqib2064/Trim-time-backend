import mongoose from 'mongoose'

const serviceSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    priceEuros: { type: Number, required: true, min: 0 },
    durationMins: { type: Number, required: true, min: 1 },
    category: {
      type: String,
      required: true,
      enum: ['Hair', 'Beard', 'VIP'],
    },
  },
  { timestamps: true },
)

export const Service =
  mongoose.models.Service || mongoose.model('Service', serviceSchema)
