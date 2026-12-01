package com.assissbot.app

import android.app.Application
import com.assissbot.app.presentation.voice.DeltaNarrator
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

@HiltAndroidApp
class AssissbotApplication : Application() {

    @Inject lateinit var deltaNarrator: DeltaNarrator

    override fun onCreate() {
        super.onCreate()
        // Accessibility Mode narration (no-op unless that mode is enabled).
        deltaNarrator.start()
    }
}
