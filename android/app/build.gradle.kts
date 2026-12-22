plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

if (file("google-services.json").exists() && project.findProperty("includeGoogleServices") == "true") {
    apply(plugin = "com.google.gms.google-services")
}

val releaseStoreFile = System.getenv("STEADLANE_RELEASE_STORE_FILE")?.takeIf(String::isNotBlank)
val releaseStorePassword = System.getenv("STEADLANE_RELEASE_STORE_PASSWORD")?.takeIf(String::isNotBlank)
val releaseKeyAlias = System.getenv("STEADLANE_RELEASE_KEY_ALIAS")?.takeIf(String::isNotBlank)
val releaseKeyPassword = System.getenv("STEADLANE_RELEASE_KEY_PASSWORD")?.takeIf(String::isNotBlank)
val releaseSigningValues = listOf(releaseStoreFile, releaseStorePassword, releaseKeyAlias, releaseKeyPassword)
val releaseSigningEnabled = releaseSigningValues.all { it != null }
if (releaseSigningValues.any { it != null } && !releaseSigningEnabled) {
    throw GradleException("Set all four STEADLANE_RELEASE_* signing variables, or leave all of them unset.")
}

android {
    namespace = "now.steadlane.app"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "now.steadlane.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 24
        versionName = "0.1.0-beta.24"
    }

    buildFeatures {
        compose = true
    }

    if (releaseSigningEnabled) {
        signingConfigs {
            create("release") {
                storeFile = file(releaseStoreFile!!)
                storeType = "PKCS12"
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }

        release {
            if (releaseSigningEnabled) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/AL2.0", "META-INF/LGPL2.1")
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation(platform("io.github.jan-tennert.supabase:bom:3.9.0"))

    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.compose.foundation:foundation:1.13.1")
    implementation("androidx.compose.material3:material3:1.5.0")
    implementation("androidx.compose.ui:ui:1.13.1")
    implementation("androidx.compose.ui:ui-tooling-preview:1.13.1")
    implementation("androidx.core:core-ktx:1.19.1")

    implementation("io.github.jan-tennert.supabase:auth-kt")
    implementation("io.ktor:ktor-client-android:3.6.0")
    implementation("io.ktor:ktor-client-content-negotiation:3.6.0")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.6.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.11.0")
    implementation("com.stripe:stripe-android:24.1.0")
    implementation("androidx.exifinterface:exifinterface:1.4.2")
    implementation("com.google.firebase:firebase-messaging:24.1.2")

    testImplementation("junit:junit:4.13.2")
    debugImplementation("androidx.compose.ui:ui-tooling:1.13.1")
}
