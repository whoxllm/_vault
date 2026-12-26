plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val runNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

// The web app (index.html and its code) is copied from the repository root into the APK.
// The catalogue, manuals and map data are read from the vault folder the user picks.
val webOut = layout.buildDirectory.dir("generated/www")
val copyWeb by tasks.registering(Sync::class) {
    from(rootProject.layout.projectDirectory.dir("..")) {
        include("index.html", "_ui/map/**", "_ui/vendor/**", "_ui/fonts/**", "tiles/fonts/**")
        exclude("**/LICENSES/**")
    }
    from("src/web")
    into(webOut.map { it.dir("www") })
}

android {
    namespace = "net.fmvault.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.fmvault.app"
        minSdk = 26
        targetSdk = 34
        versionCode = runNumber
        versionName = "0.1.$runNumber"
    }

    // release signing: the workflow writes the key from the FMV_KEYSTORE secret and passes its password
    val keystorePath = System.getenv("FMV_KEYSTORE_FILE")
    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("FMV_KEY_PASSWORD")
                keyAlias = "fmv"
                keyPassword = System.getenv("FMV_KEY_PASSWORD")
                storeType = "PKCS12"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    // the default pattern drops folders that start with "_", which would lose _ui/
    androidResources {
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
        noCompress += listOf("pbf", "woff", "woff2")
    }
    sourceSets["main"].assets.srcDir(webOut)
}

tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
}
