import { Router } from "express";
import {
  createDocument,
  deleteDocument,
  getDocument,
  getDocumentFile,
  listDocuments,
  updateDocument,
} from "../controllers/document.controller.js";
import { receivePdf } from "../middleware/uploadPdf.js";

const router = Router();

router.route("/").get(listDocuments).post(receivePdf, createDocument);
router.get("/:id/file", getDocumentFile);
router.route("/:id").get(getDocument).put(updateDocument).delete(deleteDocument);

export default router;
