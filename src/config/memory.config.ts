/**
 * Specific configuration for the memory system
 */
export const memoryConfig = {
    // Message history
    lastMessages: parseInt(process.env.MEMORY_LAST_MESSAGES || '8'),
    
    // Semantic recall
    semanticRecall: {
      enabled: process.env.MEMORY_SEMANTIC_RECALL === 'true' || false,
      topK: parseInt(process.env.MEMORY_SEMANTIC_TOP_K || '3'),
      messageRange: parseInt(process.env.MEMORY_SEMANTIC_RANGE || '10'),
      threshold: parseFloat(process.env.MEMORY_SEMANTIC_THRESHOLD || '0.7'),
    },

    // Working memory
    workingMemory: {
      enabled: process.env.MEMORY_WORKING_MEMORY === 'true' || true,
      maxSize: parseInt(process.env.MEMORY_WORKING_MAX_SIZE || '1000'),
      ttl: parseInt(process.env.MEMORY_WORKING_TTL || '57600000'), // 16h
    },

  // Performance configuration
  performance: {
    cache: {
      enabled: process.env.MEMORY_CACHE_ENABLED === 'true' || true,
      maxInstances: parseInt(process.env.MEMORY_CACHE_MAX_INSTANCES || '100'),
      ttl: parseInt(process.env.MEMORY_CACHE_TTL || '1800000'), // 30 minutes
    },

    // Automated cleanup
    cleanup: {
      enabled: process.env.MEMORY_CLEANUP_ENABLED === 'true' || true,
      interval: parseInt(process.env.MEMORY_CLEANUP_INTERVAL || '3600000'), // 1 hour
      inactiveThreshold: parseInt(process.env.MEMORY_CLEANUP_INACTIVE_THRESHOLD || '86400000'), // 24h
    },

    // Optimizations
    optimization: {
      enableCompression: process.env.MEMORY_COMPRESSION === 'true' || false,
      enableIndexing: process.env.MEMORY_INDEXING === 'true' || true,
      batchSize: parseInt(process.env.MEMORY_BATCH_SIZE || '100'),
    },
    }
} as const;

export type MemoryConfig = typeof memoryConfig;