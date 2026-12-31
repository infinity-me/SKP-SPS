/**
 * Local Expo config plugin adding a zero-dependency Android PDF page renderer (`SkpPdfRenderer`)
 * backed directly by built-in `android.graphics.pdf.PdfRenderer` (API 24+, Paper/Old Arch).
 *
 * Security invariants:
 * - Strictly restricts file paths to `<cacheDir>/skp-private-pdfs/` (canonical path check).
 * - Renders pages in memory as `data:image/png;base64,...` (never writes public files or images).
 * - Zero external Maven dependencies, zero permissions requested, zero third-party viewers/clouds.
 */
const fs = require("fs");
const path = require("path");

function formatKotlinPackage(pkg) {
  const reserved = new Set(["in", "is", "as", "object", "fun", "val", "var", "when", "package", "class", "interface"]);
  return String(pkg)
    .split(".")
    .filter(Boolean)
    .map((seg) => (reserved.has(seg) ? `\`${seg}\`` : seg))
    .join(".");
}

function buildModuleKotlin(kotlinPkg) {
  return `package ${kotlinPkg}

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.min

class SkpPdfRendererModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName(): String = "SkpPdfRenderer"

  @ReactMethod
  fun renderPdfPage(rawUri: String, pageIndex: Int, maxWidth: Int, promise: Promise) {
    Thread {
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      var page: PdfRenderer.Page? = null
      var bmp: Bitmap? = null
      try {
        val parsedPath = if (rawUri.startsWith("file://")) Uri.parse(rawUri).path else rawUri
        if (parsedPath.isNullOrBlank()) {
          promise.reject("PDF_INVALID_PATH", "Empty PDF path.")
          return@Thread
        }
        val allowedRoot = File(ctx.cacheDir, "skp-private-pdfs").canonicalFile
        val targetFile = File(parsedPath).canonicalFile
        if (!targetFile.path.startsWith(allowedRoot.path + File.separator) || !targetFile.exists() || !targetFile.isFile) {
          promise.reject("PDF_PATH_DENIED", "PDF path is outside app-private cache.")
          return@Thread
        }
        pfd = ParcelFileDescriptor.open(targetFile, ParcelFileDescriptor.MODE_READ_ONLY)
        renderer = PdfRenderer(pfd)
        val count = renderer.pageCount
        if (count <= 0 || pageIndex < 0 || pageIndex >= count) {
          promise.reject("PDF_PAGE_OUT_OF_RANGE", "Requested PDF page is out of range.")
          return@Thread
        }
        page = renderer.openPage(pageIndex)
        val safeMax = min(max(maxWidth, 320), 1600)
        val scale = safeMax.toFloat() / max(page.width, 1).toFloat()
        val outW = max(1, (page.width * scale).toInt())
        val outH = max(1, min(2600, (page.height * scale).toInt()))
        bmp = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawColor(Color.WHITE)
        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

        val baos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 92, baos)
        val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)

        val out = Arguments.createMap().apply {
          putInt("pageCount", count)
          putInt("pageIndex", pageIndex)
          putInt("width", outW)
          putInt("height", outH)
          putString("dataUri", "data:image/png;base64,$b64")
        }
        promise.resolve(out)
      } catch (e: Exception) {
        promise.reject("PDF_RENDER_FAILED", e.message ?: "Could not render PDF page.")
      } finally {
        try { page?.close() } catch (_: Exception) {}
        try { renderer?.close() } catch (_: Exception) {}
        try { pfd?.close() } catch (_: Exception) {}
        try { bmp?.recycle() } catch (_: Exception) {}
      }
    }.start()
  }
}
`;
}

function buildPackageKotlin(kotlinPkg) {
  return `package ${kotlinPkg}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class SkpPdfRendererPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(SkpPdfRendererModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function patchMainApplicationKotlin(contents) {
  if (contents.includes("add(SkpPdfRendererPackage())")) return contents;
  const anchor = /\/\/\s*add\(MyReactNativePackage\(\)\)/;
  if (anchor.test(contents)) {
    return contents.replace(anchor, "add(SkpPdfRendererPackage())");
  }
  const applyAnchor = /PackageList\(this\)\.packages\.apply\s*\{/;
  if (!applyAnchor.test(contents)) {
    throw new Error("withSkpPdfRenderer: could not locate PackageList(this).packages.apply block in MainApplication.kt");
  }
  return contents.replace(applyAnchor, "PackageList(this).packages.apply {\n              add(SkpPdfRendererPackage())");
}

function withSkpPdfRenderer(config) {
  const { withDangerousMod, withMainApplication } = require("expo/config-plugins");

  config = withMainApplication(config, (modConfig) => {
    modConfig.modResults.contents = patchMainApplicationKotlin(modConfig.modResults.contents);
    return modConfig;
  });

  config = withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const pkg = modConfig.android?.package || "in.skpsps.family.staging";
      const kotlinPkg = formatKotlinPackage(pkg);
      const srcDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        ...pkg.split(".")
      );
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, "SkpPdfRendererModule.kt"), buildModuleKotlin(kotlinPkg));
      fs.writeFileSync(path.join(srcDir, "SkpPdfRendererPackage.kt"), buildPackageKotlin(kotlinPkg));
      return modConfig;
    },
  ]);

  return config;
}

withSkpPdfRenderer.formatKotlinPackage = formatKotlinPackage;
withSkpPdfRenderer.patchMainApplicationKotlin = patchMainApplicationKotlin;
module.exports = withSkpPdfRenderer;
