package com.assissbot.app.data.remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** WAV container used for Saaras uploads and Bulbul playback. */
class WavCodecTest {

    @Test
    fun pcmWrapsAndParsesBack() {
        val pcm = ByteArray(3200) { (it % 251).toByte() }   // 100 ms @ 16 kHz mono
        val wav = SarvamSpeechClient.pcm16ToWav(pcm, 16_000)
        assertEquals(44 + pcm.size, wav.size)
        val info = SarvamSpeechClient.parseWav(wav)
        assertNotNull(info)
        assertEquals(16_000, info!!.sampleRate)
        assertEquals(1, info.channels)
        assertEquals(16, info.bitsPerSample)
        assertEquals(44, info.dataOffset)
        assertEquals(pcm.size, info.dataSize)
    }

    @Test
    fun rejectsNonWav() {
        assertNull(SarvamSpeechClient.parseWav(ByteArray(100)))
    }
}
