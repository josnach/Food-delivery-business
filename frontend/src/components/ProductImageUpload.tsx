
import { useRef, useState } from 'react';
import { ImagePlus, LoaderCircle, UploadCloud } from 'lucide-react';

const API_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

const TOKEN_KEY = 'vees_taste_admin_token';

interface ProductImageUploadProps {
  value: string;
  onChange: (url: string) => void;
}

interface UploadResponse {
  data?: {
    imageUrl?: string;
  };
  error?: {
    message?: string;
  };
}

export function ProductImageUpload({
  value,
  onChange,
}: ProductImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  async function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];

    if (!file) return;

    setError('');

    const allowedTypes = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/avif',
    ];

    if (!allowedTypes.includes(file.type)) {
      setError('Choose a JPG, PNG, WebP or AVIF image.');
      event.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError('Image must not exceed 5 MB.');
      event.target.value = '';
      return;
    }

    const token = sessionStorage.getItem(TOKEN_KEY);

    if (!token) {
      setError('Your admin session has expired. Please sign in again.');
      event.target.value = '';
      return;
    }

    const body = new FormData();
    body.append('image', file);

    setUploading(true);

    try {
      const response = await fetch(`${API_URL}/admin/uploads/image`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body,
      });

      const result = (await response.json()) as UploadResponse;

      if (!response.ok) {
        throw new Error(
          result.error?.message ?? 'Image upload failed.',
        );
      }

      const imageUrl = result.data?.imageUrl;

      if (!imageUrl) {
        throw new Error('The image was uploaded but no image URL was returned.');
      }

      onChange(imageUrl);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : 'Unable to upload image. Please try again.',
      );
    } finally {
      setUploading(false);

      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  }

  return (
    <div className="product-image-upload">
      <div className="product-image-upload-heading">
        <div>
          <strong>Product photograph</strong>
          <p>Upload a clear photograph of this food item.</p>
        </div>

        <ImagePlus size={23} />
      </div>

      {value ? (
        <div className="product-image-upload-preview">
          <img src={value} alt="Product preview" />

          <button
            type="button"
            className="admin-secondary-button"
            onClick={() => onChange('')}
            disabled={uploading}
          >
            Remove image
          </button>
        </div>
      ) : (
        <div className="product-image-upload-empty">
          <UploadCloud size={32} />
          <strong>No product image selected</strong>
          <span>JPG, PNG, WebP or AVIF · Maximum 5 MB</span>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        onChange={handleFileChange}
        hidden
      />

      <button
        type="button"
        className="admin-primary-button product-image-upload-button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
      >
        {uploading ? (
          <>
            <LoaderCircle size={17} className="upload-spinner" />
            Uploading image...
          </>
        ) : (
          <>
            <UploadCloud size={17} />
            {value ? 'Replace image' : 'Choose image'}
          </>
        )}
      </button>

      {error && (
        <p className="product-image-upload-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
