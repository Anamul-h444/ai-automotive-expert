import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { cleanupStagedFile, ensureDocumentStorage } from "../services/documentStorage.js";

const MAX_PDF_SIZE = 50 * 1024 * 1024;

const diskStorage = multer.diskStorage({
  destination(req, _file, callback) {
    ensureDocumentStorage()
      .then(({ stagingRoot }) => {
        req.documentStagingRoot = stagingRoot;
        callback(null, stagingRoot);
      })
      .catch(callback);
  },
  filename(req, _file, callback) {
    const name = `${randomUUID()}.upload`;
    req.documentStagingPath = path.join(req.documentStagingRoot, name);
    callback(null, name);
  },
});

const pdfUpload = multer({
  storage: diskStorage,
  limits: { fileSize: MAX_PDF_SIZE, files: 1, fields: 8, fieldSize: 4096, parts: 10 },
  fileFilter(_req, file, callback) {
    const hasPdfExtension = path.extname(file.originalname).toLowerCase() === ".pdf";
    if (file.mimetype !== "application/pdf" || !hasPdfExtension) {
      const error = new Error("শুধু PDF ফাইল আপলোড করা যাবে।");
      error.statusCode = 415;
      error.code = "INVALID_PDF_TYPE";
      return callback(error);
    }
    callback(null, true);
  },
});

export function receivePdf(req, res, next) {
  pdfUpload.single("file")(req, res, async (error) => {
    if (error) {
      await cleanupStagedFile(req.documentStagingPath).catch((cleanupError) => {
        console.error("Temporary document cleanup failed:", cleanupError.message);
      });
      return next(error);
    }
    next();
  });
}
