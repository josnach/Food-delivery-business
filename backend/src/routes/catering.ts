import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';

export const cateringRouter = Router();

const enquirySchema = z.object({
  type: z.enum(['CORPORATE', 'SOCIAL_EVENT', 'CUSTOM_BULK']),
  contactName: z.string().trim().min(2).max(120),
  organisation: z.string().trim().max(160).optional().nullable(),
  email: z.string().trim().email().max(180),
  phone: z.string().trim().min(7).max(30),
  eventName: z.string().trim().max(160).optional().nullable(),
  eventDate: z.string().datetime().optional().nullable(),
  guestCount: z.number().int().positive().max(100000).optional().nullable(),
  venueAddress: z.string().trim().max(500).optional().nullable(),
  requirements: z.string().trim().min(10).max(5000),
});

cateringRouter.post('/enquiries', async (req, res, next) => {
  try {
    const parsed = enquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Please review the enquiry details.', details: parsed.error.flatten() } });
      return;
    }
    const data = parsed.data;
    const reference = `VT-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const enquiry = await prisma.cateringEnquiry.create({
      data: {
        reference,
        type: data.type,
        contactName: data.contactName,
        organisation: data.organisation || null,
        email: data.email,
        phone: data.phone,
        eventName: data.eventName || null,
        eventDate: data.eventDate ? new Date(data.eventDate) : null,
        guestCount: data.guestCount ?? null,
        venueAddress: data.venueAddress || null,
        requirements: data.requirements,
      },
      select: { reference: true, createdAt: true },
    });
    res.status(201).json({ data: enquiry, message: 'Your enquiry has been received. Our catering team will contact you.' });
  } catch (error) {
    next(error);
  }
});
