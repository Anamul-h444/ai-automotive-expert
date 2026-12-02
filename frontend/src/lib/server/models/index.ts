import Vehicle from "./Vehicle";
import VehicleDocument from "./Document";
import DocumentPage from "./DocumentPage";
import DocumentChunk from "./DocumentChunk";
import User from "./User";
import Conversation from "./Conversation";
import QuestionLog from "./QuestionLog";
import UsageCounter from "./UsageCounter";

export { Vehicle, VehicleDocument, DocumentPage, DocumentChunk, User, Conversation, QuestionLog, UsageCounter };

/** Models use autoIndex:false; create their ordinary indexes once per process. */
export async function ensureModelIndexes() {
  await Promise.all([Vehicle, VehicleDocument, DocumentPage, DocumentChunk, User, Conversation, QuestionLog, UsageCounter].map((model) => (model as typeof Vehicle).createIndexes()));
}
