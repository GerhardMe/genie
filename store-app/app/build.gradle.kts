// The Genie store app. scripts/build.py generates app/build-input/res (name, icon, accent color)
// and passes appId / version / siteUrl as Gradle properties.
plugins { id("com.android.application") }

val input = "build-input"
fun prop(name: String, default: String) = (project.findProperty(name) as String?) ?: default

android {
    namespace = "store.genie"
    compileSdk = 35

    defaultConfig {
        applicationId = prop("appId", "store.genie.dev")
        minSdk = 29
        targetSdk = 35
        versionCode = prop("versionCode", "1").toInt()
        versionName = prop("versionName", "1.0")
        buildConfigField("String", "SITE_URL", "\"" + prop("siteUrl", "http://localhost:8000/") + "\"")
    }

    buildFeatures { buildConfig = true }

    sourceSets["main"].res.srcDirs("src/main/res", "$input/res")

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
        includeInApk = false
        includeInBundle = false
    }
}
