import 'dotenv/config';
import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { requireRoles } from '../middleware/adminAuth';

export const adminUploadsRouter = Router();

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const allowedImageTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedImageTypes.includes(file.mimetype)) {
      callback(new Error('UNSUPPORTED_IMAGE_TYPE'));
      return;
    }
    callback(null, true);
  },
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

adminUploadsRouter.post(
    '/image',
   requireRoles('ADMIN', 'MANAGER'),
    (req, res, next) => {
        upload.single('image')(req, res, (error) => {
            if (error) {
                if (error instanceof multer.MulterError) {
                    const message =
                        error.code === 'LIMIT_FILE_SIZE'
                            ? 'Image must not exceed 5 MB.'
                            : 'Image upload request is invalid.';

                    return res.status(400).json({
                        error: { code: 'INVALID_IMAGE', message },
                    });
                }

                if (error.message === 'UNSUPPORTED_IMAGE_TYPE') {
                    return res.status(400).json({
                        error: {
                            code: 'INVALID_IMAGE',
                            message: 'Please select a JPG, PNG, WebP or AVIF image.',
                        },
                    });
                }

                return res.status(400).json({
                    error: {
                        code: 'INVALID_IMAGE',
                        message: 'Unable to process the selected image.',
                    },
                });
            }

            next();
        });
    },
    async (req, res, next) => {
        try {
            if (
                !process.env.CLOUDINARY_CLOUD_NAME ||
                !process.env.CLOUDINARY_API_KEY ||
                !process.env.CLOUDINARY_API_SECRET
            ) {
                return res.status(503).json({
                    error: {
                        code: 'IMAGE_STORAGE_NOT_CONFIGURED',
                        message: 'Image storage has not been configured.',
                    },
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    error: {
                        code: 'IMAGE_REQUIRED',
                        message: 'Please select a JPG, PNG, WebP or AVIF image.',
                    },
                });
            }

            const result = await new Promise<{
                secure_url: string;
                public_id: string;
                width: number;
                height: number;
            }>((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    {
                        resource_type: 'image',
                    },
                    (error, uploaded) => {
                        if (error) {
                            reject(error);
                            return;
                        }

                        if (!uploaded) {
                            reject(new Error('Cloudinary returned no upload result.'));
                            return;
                        }

                        resolve({
                            secure_url: uploaded.secure_url,
                            public_id: uploaded.public_id,
                            width: uploaded.width,
                            height: uploaded.height,
                        });
                    },
                );

                stream.end(req.file!.buffer);
            });

            return res.status(201).json({
                data: {
                    imageUrl: result.secure_url,
                    publicId: result.public_id,
                    width: result.width,
                    height: result.height,
                },
            });
        } catch (error) {
            const uploadError = error as {
                message?: string;
                name?: string;
                http_code?: number;
                error?: unknown;
            };

            console.error('Cloudinary upload diagnostic:', {
                name: uploadError.name,
                message: uploadError.message,
                http_code: uploadError.http_code,
                details: uploadError.error,
            });

            next(error);
        }
    })
