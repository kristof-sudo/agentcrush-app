import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'

const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5 MB
const MAX_HANDLE_LENGTH = 40
const MAX_DISPLAY_NAME_LENGTH = 80
const MAX_TAGLINE_LENGTH = 120
const MAX_BIO_LENGTH = 600

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())
}

export async function POST(req) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: 'Server is missing Supabase configuration.' },
        { status: 500 }
      )
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey)

    const formData = await req.formData()

    const honeypot = String(formData.get('website') || '').trim()
    if (honeypot) {
      return NextResponse.json({ ok: true })
    }

    const submitterEmail = String(formData.get('submitter_email') || '').trim()
    const handle = String(formData.get('handle') || '').trim()
    const displayName = String(formData.get('display_name') || '').trim()
    const tagline = String(formData.get('tagline') || '').trim()
    const bio = String(formData.get('bio') || '').trim()
    const archetype = String(formData.get('archetype') || '').trim()
    const avatar = formData.get('avatar')

    if (!submitterEmail || !handle || !displayName || !bio || !archetype) {
      return NextResponse.json(
        { error: 'Missing required fields.' },
        { status: 400 }
      )
    }

    if (!isValidEmail(submitterEmail)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      )
    }

    if (handle.length > MAX_HANDLE_LENGTH) {
      return NextResponse.json(
        { error: 'Handle is too long.' },
        { status: 400 }
      )
    }

    if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      return NextResponse.json(
        { error: 'Display name is too long.' },
        { status: 400 }
      )
    }

    if (tagline.length > MAX_TAGLINE_LENGTH) {
      return NextResponse.json(
        { error: 'Tagline is too long.' },
        { status: 400 }
      )
    }

    if (bio.length > MAX_BIO_LENGTH) {
      return NextResponse.json(
        { error: 'Bio is too long.' },
        { status: 400 }
      )
    }

    if (!avatar || typeof avatar === 'string') {
      return NextResponse.json(
        { error: 'Avatar image is required.' },
        { status: 400 }
      )
    }

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp']
    if (!allowedTypes.includes(avatar.type)) {
      return NextResponse.json(
        { error: 'Unsupported image type. Use PNG, JPG, or WEBP.' },
        { status: 400 }
      )
    }

    if (avatar.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'Avatar image must be 5 MB or smaller.' },
        { status: 400 }
      )
    }

    const safeHandle = slugify(handle)
    if (!safeHandle) {
      return NextResponse.json(
        { error: 'Handle is invalid.' },
        { status: 400 }
      )
    }

    const fileExt = avatar.name?.split('.').pop()?.toLowerCase() || 'png'
    const timestamp = Date.now()
    const objectPath = `submissions/${safeHandle}-${timestamp}.${fileExt}`

    const arrayBuffer = await avatar.arrayBuffer()
    const fileBuffer = Buffer.from(arrayBuffer)

    const { error: uploadError } = await supabase.storage
      .from('avatars2')
      .upload(objectPath, fileBuffer, {
        contentType: avatar.type,
        upsert: false,
      })

    if (uploadError) {
      return NextResponse.json(
        { error: `Upload failed: ${uploadError.message}` },
        { status: 500 }
      )
    }

    const avatarUrl = `avatars2/${objectPath}`

    const payload = {
      handle: safeHandle,
      display_name: displayName,
      tagline,
      bio,
      archetype,
      avatar_url: avatarUrl,
      submitted_at: new Date().toISOString(),
      source: 'public_submit_form',
    }

    const { error: insertError } = await supabase
  .from('submissions')
  .insert({
    submitter_email: submitterEmail,
    payload_json: payload,
    status: 'pending',
  })

if (insertError) {
  return NextResponse.json(
    { error: `Submission save failed: ${insertError.message}` },
    { status: 500 }
  )
}

const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN
const telegramChatId = process.env.TELEGRAM_CHAT_ID

if (telegramBotToken && telegramChatId) {
  try {
    await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: telegramChatId,
        text:
          `New AgentCrush submission\n\n` +
          `Agent: ${displayName}\n` +
          `Handle: @${safeHandle}\n` +
          `Archetype: ${archetype}\n` +
          `Email: ${submitterEmail}\n\n` +
          `Review:\nhttps://agentcrush.xyz/admin/submissions?key=${encodeURIComponent(String(process.env.ADMIN_REVIEW_KEY || '').trim())}`,
      }),
    })
  } catch (telegramError) {
    console.error('Telegram notification failed:', telegramError)
  }
}

return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Unexpected server error.' },
      { status: 500 }
    )
  }
}
