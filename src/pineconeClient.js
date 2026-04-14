import { Pinecone } from "@pinecone-database/pinecone";
import { config } from "./config.js";

let _client = null;

export function getPineconeClient() {
    if (!_client) {
        _client = new Pinecone({
            apiKey: config.pinecone.apiKey,
        });
    }
    return _client;
}

export function getPineconeIndex(indexName) {
    const client = getPineconeClient();
    return client.index(indexName);
}