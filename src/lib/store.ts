// NOTE: server-only module. Shared storage layer for all editable site content.
// Uses Cloudflare R2 (S3 API) in production, local files in dev, or read-only seed fallback.
import { unstable_cache, revalidateTag } from 'next/cache'
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const LOCAL_DIR = path.join(process.cwd(), '.cms-data')

export function hasR2(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME
  )
}

function isLocalFileMode(): boolean {
  return !hasR2() && process.env.NODE_ENV !== 'production'
}

/** True when saving is possible (Cloudflare R2 configured, or local dev). */
export function storageWritable(): boolean {
  return hasR2() || isLocalFileMode()
}

function getS3Client(): S3Client | null {
  const accountId = process.env.R2_ACCOUNT_ID
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY

  if (!accountId || !accessKeyId || !secretAccessKey) return null

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  })
}

function cacheTag(key: string): string {
  return `store:${key}`
}

async function readJsonUncached<T>(key: string, fallback: T): Promise<T> {
  if (hasR2()) {
    try {
      const s3 = getS3Client()
      if (!s3) return fallback
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        })
      )
      if (!res.Body) return fallback
      const str = await res.Body.transformToString()
      return JSON.parse(str) as T
    } catch (err) {
      console.error(`[store] R2 read failed for ${key}:`, err)
      return fallback
    }
  }

  if (isLocalFileMode()) {
    try {
      const raw = await fs.readFile(path.join(LOCAL_DIR, key), 'utf8')
      return JSON.parse(raw) as T
    } catch {
      return fallback // not written yet
    }
  }

  return fallback
}

/**
 * Read a JSON document by key (e.g. "blog/posts.json"). Cached in the Next data
 * cache and tagged so a write to the same key invalidates it.
 */
export async function readJson<T>(key: string, fallback: T): Promise<T> {
  const cached = unstable_cache(
    () => readJsonUncached(key, fallback),
    ['store', key],
    { tags: [cacheTag(key)] }
  )
  return cached()
}

/** Write a JSON document by key and invalidate its cached read. */
export async function writeJson<T>(key: string, data: T): Promise<void> {
  const json = JSON.stringify(data, null, 2)

  if (hasR2()) {
    const s3 = getS3Client()
    if (!s3) throw new Error('Cloudflare R2 client misconfigured.')
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: json,
        ContentType: 'application/json',
      })
    )
  } else if (isLocalFileMode()) {
    const file = path.join(LOCAL_DIR, key)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, json, 'utf8')
  } else {
    throw new Error(
      'Cloudflare R2 Storage is not configured — cannot save. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME to environment variables.'
    )
  }

  revalidateTag(cacheTag(key), { expire: 0 })
}

/**
 * Store an uploaded image and return a public URL for it.
 */
export async function uploadImage(
  filename: string,
  data: ArrayBuffer,
  contentType: string
): Promise<string> {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'image'

  if (hasR2()) {
    const s3 = getS3Client()
    if (!s3) throw new Error('Cloudflare R2 client misconfigured.')
    const uniqueKey = `gallery/uploads/${Date.now()}-${safeName}`
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: uniqueKey,
        Body: Buffer.from(data),
        ContentType: contentType,
      })
    )
    const publicUrl =
      process.env.R2_PUBLIC_URL ||
      `https://${process.env.R2_BUCKET_NAME}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    return `${publicUrl.replace(/\/$/, '')}/${uniqueKey}`
  }

  if (isLocalFileMode()) {
    const dir = path.join(process.cwd(), 'public', 'gallery', 'uploads')
    await fs.mkdir(dir, { recursive: true })
    const unique = `${Date.now()}-${safeName}`
    await fs.writeFile(path.join(dir, unique), Buffer.from(data))
    return `/gallery/uploads/${unique}`
  }

  throw new Error('Cloudflare R2 Storage is not configured — cannot upload images.')
}

/**
 * Delete a previously-uploaded image.
 */
export async function deleteUpload(url: string): Promise<void> {
  if (!url) return
  try {
    if (hasR2()) {
      const s3 = getS3Client()
      if (!s3) return
      const publicUrl = process.env.R2_PUBLIC_URL || ''
      let key = url
      if (publicUrl && url.startsWith(publicUrl)) {
        key = url.replace(publicUrl, '').replace(/^\//, '')
      } else if (url.includes('gallery/uploads/')) {
        key = 'gallery/uploads/' + url.split('gallery/uploads/')[1]
      }
      await s3.send(
        new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        })
      )
    } else if (isLocalFileMode() && url.startsWith('/gallery/uploads/')) {
      await fs.rm(path.join(process.cwd(), 'public', url), { force: true })
    }
  } catch (err) {
    console.error('[store] deleteUpload failed for', url, err)
  }
}
