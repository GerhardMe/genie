// Generic shell that wraps one web app (HTML/JS/CSS) into a native APK.
// scripts/build.py fills app/build-input/ (manifest, res, assets/www) for each app,
// then runs assembleRelease. Signing comes from environment variables.
plugins { id("com.android.application") }

val input = "build-input"
fun prop(name: String, default: String) = (project.findProperty(name) as String?) ?: default

android {
    namespace = "store.shell"
    compileSdk = 35

    defaultConfig {
        applicationId = prop("appId", "store.example.app")
        minSdk = 29
        targetSdk = 35
        versionCode = prop("versionCode", "1").toInt()
        versionName = prop("versionName", "1.0")
        buildConfigField("String", "STORE_ID", "\"" + prop("storeId", "") + "\"")
        buildConfigField("String", "SITE_URL", "\"" + prop("siteUrl", "http://localhost:8000/") + "\"")   // Genie: where store.json is
        // app.yml capabilities, comma-separated (internet,microphone,alarms,launcher)
        buildConfigField("String", "CAPABILITIES", "\"" + prop("capabilities", "") + "\"")
    }

    buildFeatures { buildConfig = true }

    sourceSets["main"].apply {
        manifest.srcFile("$input/AndroidManifest.xml")
        res.srcDirs("src/main/res", "$input/res")
        java.srcDirs("src/main/java", "$input/java")   // the app's own native code, if any (apps/<slug>/android/java)
        assets.srcDirs("src/main/assets", "$input/assets")   // genie.js + the app (www/)
    }

    val ks = System.getenv("KEYSTORE_PATH")
    if (!ks.isNullOrBlank()) {
        signingConfigs.create("release") {
            storeFile = file(ks)
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = System.getenv("KEY_ALIAS")
            keyPassword = System.getenv("KEYSTORE_PASSWORD")
            enableV1Signing = false
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            if (!ks.isNullOrBlank()) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    dependenciesInfo {
        // F-Droid-friendly: no encrypted Google dependency blob in the APK
        includeInApk = false
        includeInBundle = false
    }
}
