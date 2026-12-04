plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "it.marconeri.heartmonitor.bridge"
    compileSdk = 36

    defaultConfig {
        applicationId = "it.marconeri.heartmonitor.bridge"
        minSdk = 28
        targetSdk = 35
        versionCode = 4
        versionName = "1.3-auto-sync"
    }

    signingConfigs {
        create("stable") {
            storeFile = file("heart-monitor-update.jks")
            storePassword = "HeartMonitor2026"
            keyAlias = "heartmonitor"
            keyPassword = "HeartMonitor2026"
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("stable")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.work:work-runtime-ktx:2.12.0")
}
