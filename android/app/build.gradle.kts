plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.hilt)
    alias(libs.plugins.ksp)
}

android {
    namespace = "com.assissbot.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.assissbot.app"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // Secrets are NOT baked into the APK by default. Release builds ship empty
        // strings; users enter their own keys in Provider Studio (stored via DataStore
        // / Keystore). Debug builds inject local.properties values for dev testing only.
        buildConfigField("String", "ANTHROPIC_API_KEY", "\"\"")
        buildConfigField("String", "FREELLM_API_KEY", "\"\"")
        buildConfigField("String", "FREELLM_BASE_URL", "\"\"")
        buildConfigField("String", "SARVAM_API_KEY", "\"\"")
    }

    buildTypes {
        debug {
            // Dev-only credentials from local.properties (gitignored). Debug APK only.
            val anthropicApiKey = project.findProperty("ANTHROPIC_API_KEY") as String? ?: ""
            val freeLlmApiKey   = project.findProperty("FREELLM_API_KEY") as String? ?: ""
            val freeLlmBaseUrl  = project.findProperty("FREELLM_BASE_URL") as String? ?: ""
            val sarvamApiKey    = project.findProperty("SARVAM_API_KEY") as String? ?: ""
            buildConfigField("String", "ANTHROPIC_API_KEY", "\"$anthropicApiKey\"")
            buildConfigField("String", "FREELLM_API_KEY", "\"$freeLlmApiKey\"")
            buildConfigField("String", "FREELLM_BASE_URL", "\"$freeLlmBaseUrl\"")
            buildConfigField("String", "SARVAM_API_KEY", "\"$sarvamApiKey\"")
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)

    // Compose BOM
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    debugImplementation(libs.androidx.ui.tooling)

    // Hilt
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.hilt.navigation.compose)

    // Room
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)

    // Retrofit + OkHttp
    implementation(libs.retrofit)
    implementation(libs.retrofit.gson)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.gson)

    // DataStore
    implementation(libs.datastore.preferences)

    // Coroutines
    implementation(libs.coroutines.android)

    // Permissions
    implementation(libs.accompanist.permissions)

    // Unit tests (JVM)
    testImplementation(libs.junit)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
