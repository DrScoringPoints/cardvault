import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun loadKeystoreProps(): Properties? {
    val local = Properties()
    val localFile = rootProject.file("local.properties")
    if (localFile.exists()) localFile.inputStream().use { local.load(it) }
    val path = local.getProperty("cardvault.keystoreProps")
        ?: rootProject.file("keystore.properties").absolutePath
    val file = file(path)
    if (!file.exists()) return null
    return Properties().apply { file.inputStream().use { load(it) } }
}

// The web app is built by Vite into ../../dist-android (`npm run build:android` in the repo root, or run
// android/build-apk.sh). Target chrome83 keeps it parseable by older Android System WebViews. It is copied
// into the APK as assets/www/.
val webDist = rootProject.file("../dist-android")
val webAssetsRoot = layout.buildDirectory.dir("generated/web")
val syncWeb by tasks.registering(Sync::class) {
    doFirst {
        require(File(webDist, "index.html").exists()) { "Missing $webDist/index.html. Run `npm run build:android` in the web app first." }
    }
    from(webDist)
    into(webAssetsRoot.map { it.dir("www") })
}

android {
    namespace = "com.cardvault.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.cardvault.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 31
        versionName = "1.0.5.15"
        // The phone is arm64; the ML Kit text model carries a native library per ABI, so ship only arm64 (-PcvAbis=arm64-v8a,x86_64 for an emulator build).
        ndk { abiFilters += (project.findProperty("cvAbis") as String? ?: "arm64-v8a").split(",") }
    }

    signingConfigs {
        val props = loadKeystoreProps()
        if (props != null) {
            create("release") {
                storeFile = file(props.getProperty("storeFile"))
                storePassword = props.getProperty("storePassword")
                keyAlias = props.getProperty("keyAlias")
                keyPassword = props.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
        debug {
            // Side-by-side test build: own package, devtools-enabled WebView (see MainActivity).
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    sourceSets["main"].assets.srcDir(webAssetsRoot)

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
}

tasks.named("preBuild") { dependsOn(syncWeb) }

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    // Set-code scanner: CameraX preview + on-device ML Kit text recognition (bundled Latin model, no network, no Play services).
    implementation("androidx.camera:camera-core:1.4.2")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")
    implementation("com.google.mlkit:text-recognition:16.0.1")
}
