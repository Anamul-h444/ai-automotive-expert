import { Router } from "express";
import {
  createDocument,
  deleteDocument,
  getDocument,
  getDocumentFile,
  getDocumentProcessing,
  listDocumentPages,
  listDocuments,
  processDocument,
  updateDocument,
} from "../controllers/document.controller.js";
import { receivePdf } from "../middleware/uploadPdf.js";

const router = Router();

router.route("/").get(listDocuments).post(receivePdf, createDocument);
router.post("/:id/process", processDocument);
router.post("/:id/reprocess", processDocument);
router.get("/:id/processing", getDocumentProcessing);
router.get("/:id/pages", listDocumentPages);
router.get("/:id/file", getDocumentFile);
router.route("/:id").get(getDocument).put(updateDocument).delete(deleteDocument);

export default router;
