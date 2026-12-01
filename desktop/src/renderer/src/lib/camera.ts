// One-shot camera capture for document reading. The main process asks for a frame; the camera is
// on only for the ~2 seconds it takes to expose and grab it, then every track is stopped.

const MAX_EDGE = 1600

export async function captureFrame(): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'environment' },
    audio: false
  })
  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await video.play()
    // Let auto-exposure and focus settle; the first frames are usually dark or blurry.
    await new Promise((r) => setTimeout(r, 1200))
    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) throw new Error('the camera gave an empty picture')
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    video.srcObject = null
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    for (const t of stream.getTracks()) t.stop()
  }
}

/** Answer the main process's frame requests. Returns the unsubscribe function. */
export function serveCameraRequests(onShutter?: () => void): () => void {
  return window.assissbot.onCameraCapture(async (id) => {
    try {
      const dataUrl = await captureFrame()
      onShutter?.()
      await window.assissbot.sendCameraFrame(id, dataUrl)
    } catch (e) {
      const name = (e as DOMException)?.name
      const msg = name === 'NotFoundError' ? 'no camera was found'
        : name === 'NotAllowedError' ? 'camera access is blocked in Windows privacy settings'
          : name === 'NotReadableError' ? 'another app is using the camera'
            : (e as Error).message
      await window.assissbot.sendCameraFrame(id, null, msg)
    }
  })
}
