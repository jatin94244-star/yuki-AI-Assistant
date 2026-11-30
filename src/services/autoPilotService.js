import fs from 'node:fs';
import path from 'node:path';

/**
 * Orchestrates the end-to-end autonomous YouTube pipeline:
 * Discover Trending -> Plan Script -> Synthesize Voice -> Render MP4 & Thumbnail -> Publish via YouTube OAuth.
 */
export function createAutoPilotService(
  db,
  {
    trendingService,
    videoRendererService,
    youtubeUploadService,
    videosRoot = path.resolve(process.cwd(), 'data', 'videos'),
  },
) {
  let schedulerTimer = null;
  let scheduleConfig = {
    enabled: false,
    intervalHours: 12,
    channelId: 1,
    category: 'all',
    regionCode: 'IN',
    format: 'shorts',
    language: 'hi',
    voiceGender: 'male',
    visualStyle: 'cyber',
    privacyStatus: 'private',
    autoPublish: false,
    lastRunAt: null,
    nextRunAt: null,
  };

  const listChannelsStmt = db.prepare(`SELECT * FROM channels ORDER BY id ASC`);
  const getChannelStmt = db.prepare(`SELECT * FROM channels WHERE id = ?`);
  const insertChannelStmt = db.prepare(`
    INSERT INTO channels (name, category, language, voice_gender, format, visual_style, region_code, youtube_refresh_token, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const deleteChannelStmt = db.prepare(`DELETE FROM channels WHERE id = ?`);

  const insertJobStmt = db.prepare(`
    INSERT INTO autopilot_jobs (
      category, region_code, format, title, thumbnail_text, description,
      tags_json, script_json, voice_provider, video_path, thumbnail_path,
      status, privacy_status, language, channel_id, visual_style, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateRenderedStmt = db.prepare(`
    UPDATE autopilot_jobs
    SET voice_provider = ?, video_path = ?, thumbnail_path = ?, status = ?
    WHERE id = ?
  `);
  const updatePublishedStmt = db.prepare(`
    UPDATE autopilot_jobs
    SET status = ?, privacy_status = ?, youtube_video_id = ?, youtube_url = ?, error_message = ''
    WHERE id = ?
  `);
  const updateErrorStmt = db.prepare(`
    UPDATE autopilot_jobs SET status = ?, error_message = ? WHERE id = ?
  `);
  const listJobsStmt = db.prepare(`
    SELECT * FROM autopilot_jobs ORDER BY id DESC LIMIT ?
  `);
  const getJobStmt = db.prepare(`SELECT * FROM autopilot_jobs WHERE id = ?`);
  const deleteJobStmt = db.prepare(`DELETE FROM autopilot_jobs WHERE id = ?`);

  function sanitizeChannel(row) {
    if (!row) return null;
    const { youtube_refresh_token, ...safe } = row;
    return {
      ...safe,
      hasCustomOAuth: Boolean(youtube_refresh_token),
    };
  }

  function listChannels() {
    return listChannelsStmt.all().map(sanitizeChannel);
  }

  function getChannelRaw(id) {
    return getChannelStmt.get(Number(id)) || null;
  }

  function createChannel({
    name,
    category = 'manga',
    language = 'hi',
    voiceGender = 'male',
    format = 'shorts',
    visualStyle = 'manga',
    regionCode = 'IN',
    youtubeRefreshToken = '',
  }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Channel name is required.');
    const now = new Date().toISOString();
    const info = insertChannelStmt.run(
      cleanName,
      category,
      language,
      voiceGender,
      format,
      visualStyle,
      regionCode,
      String(youtubeRefreshToken || '').trim(),
      now,
    );
    return sanitizeChannel(getChannelRaw(info.lastInsertRowid));
  }

  function deleteChannel(id) {
    const info = deleteChannelStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  function hydrateJob(row) {
    if (!row) return null;
    const ch = row.channel_id ? getChannelRaw(row.channel_id) : null;
    return {
      ...row,
      channelName: ch?.name || 'Default Channel',
      tags: JSON.parse(row.tags_json || '[]'),
      script: JSON.parse(row.script_json || '{}'),
      hasVideo: Boolean(row.video_path && fs.existsSync(row.video_path)),
      hasThumbnail: Boolean(row.thumbnail_path && fs.existsSync(row.thumbnail_path)),
      videoStreamUrl: row.video_path ? `/api/autopilot/jobs/${row.id}/video.mp4` : '',
      thumbnailUrl: row.thumbnail_path ? `/api/autopilot/jobs/${row.id}/thumbnail.png` : '',
    };
  }

  function listJobs(limit = 20, channelId = null) {
    const rows = listJobsStmt.all(limit).map(hydrateJob);
    return channelId ? rows.filter((j) => Number(j.channel_id) === Number(channelId)) : rows;
  }

  function getJob(id) {
    return hydrateJob(getJobStmt.get(Number(id)));
  }

  function deleteJob(id) {
    const job = getJob(id);
    if (job && job.status !== 'rendering') {
      const dir = path.join(videosRoot, `job-${job.id}`);
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const info = deleteJobStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  async function publishJob(id, privacyStatus = 'private') {
    const job = getJob(id);
    if (!job) throw new Error('Auto-pilot job not found.');
    if (!job.hasVideo) throw new Error('Rendered MP4 file does not exist for this job.');

    const ch = job.channel_id ? getChannelRaw(job.channel_id) : null;
    try {
      const uploaded = await youtubeUploadService.uploadVideo({
        filePath: job.video_path,
        thumbnailPath: job.thumbnail_path,
        title: job.title,
        description: job.description,
        tags: job.tags,
        privacyStatus,
        refreshToken: ch?.youtube_refresh_token || '',
      });
      updatePublishedStmt.run('published', uploaded.privacyStatus, uploaded.videoId, uploaded.url, job.id);
      return getJob(job.id);
    } catch (err) {
      updateErrorStmt.run('upload_failed', err.message, job.id);
      throw err;
    }
  }

  async function runPipeline({
    channelId = 1,
    category,
    regionCode,
    format,
    language,
    voiceGender,
    visualStyle,
    customTopic = '',
    customStory = '',
    customImages = [],
    exactStory = false,
    privacyStatus = 'private',
    autoPublish = false,
  } = {}) {
    const channel = channelId ? getChannelRaw(channelId) : null;
    const effCategory = category || channel?.category || 'all';
    const effRegion = regionCode || channel?.region_code || 'IN';
    const effFormat = format || channel?.format || 'shorts';
    const effLanguage = language || channel?.language || 'hi';
    const effVoiceGender = voiceGender || channel?.voice_gender || 'male';
    const effStyle = visualStyle || channel?.visual_style || (effCategory === 'manga' || effCategory === 'anime' ? 'manga' : 'cyber');

    const cleanStory = String(customStory || '').trim();
    const cleanCustomImages = Array.isArray(customImages) ? customImages.filter(Boolean) : [];
    const needAutoArt = !cleanStory || cleanCustomImages.length < 2;

    let trending = { category: effCategory, regionCode: effRegion, provider: 'custom-story', videos: [] };
    if (needAutoArt) {
      try {
        trending = await trendingService.discoverTrending({
          category: effCategory,
          regionCode: effRegion,
          customTopic,
          maxResults: 8,
        });
      } catch (err) {
        console.warn('[AutoPilot] Trend discovery failed, continuing with direct planner:', err.message);
        trending = { category: effCategory, regionCode: effRegion, provider: 'direct-fallback', videos: [] };
      }
    }

    const plan = cleanStory
      ? await trendingService.planVideoFromCustomStory({
          storyText: cleanStory,
          titleHint: customTopic,
          category: effCategory,
          format: effFormat,
          language: effLanguage,
          trendingVideos: trending.videos || [],
          customImages: cleanCustomImages,
          exactNarration: Boolean(exactStory),
        })
      : await trendingService.planVideoFromTrends({
          trendingVideos: trending.videos,
          category: effCategory,
          format: effFormat,
          language: effLanguage,
          customTopic,
        });

    const now = new Date().toISOString();
    const info = insertJobStmt.run(
      effCategory,
      effRegion,
      effFormat,
      plan.title,
      plan.thumbnailText,
      plan.description,
      JSON.stringify(plan.tags || []),
      JSON.stringify(plan),
      '',
      '',
      '',
      'rendering',
      privacyStatus,
      effLanguage,
      channel?.id || Number(channelId) || 1,
      effStyle,
      now,
    );
    const jobId = Number(info.lastInsertRowid);
    const outDir = path.join(videosRoot, `job-${jobId}`);

    try {
      const narrationText = plan.scenes.map((s) => s.narration).join(' ');
      const { audioPath, voiceProvider } = await videoRendererService.synthesizeVoice({
        text: narrationText,
        outDir,
        language: effLanguage,
        voiceGender: effVoiceGender,
      });

      const { slidePaths, bgPaths = [], hudPaths = [], thumbnailPath } = await videoRendererService.renderVisualAssets({
        title: plan.title,
        thumbnailText: plan.thumbnailText,
        category: effCategory,
        scenes: plan.scenes,
        format: effFormat,
        visualStyle: effStyle,
        backgroundUrls: plan.backgroundUrls || [],
        outDir,
      });

      const outputMp4Path = path.join(outDir, 'video.mp4');
      await videoRendererService.renderMp4({
        slidePaths,
        bgPaths,
        hudPaths,
        scenes: plan.scenes,
        audioPath,
        outputMp4Path,
        format: effFormat,
      });

      updateRenderedStmt.run(voiceProvider, outputMp4Path, thumbnailPath, 'rendered', jobId);

      if (autoPublish) {
        const publishedJob = await publishJob(jobId, privacyStatus);
        return { job: publishedJob, trending };
      }

      return { job: getJob(jobId), trending };
    } catch (err) {
      updateErrorStmt.run('failed', err.message, jobId);
      throw err;
    }
  }

  function getScheduleStatus() {
    return {
      ...scheduleConfig,
      oauthConfigured: youtubeUploadService.isConfigured(),
    };
  }

  function configureSchedule(opts = {}) {
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }

    const enabled = Boolean(opts.enabled);
    const intervalHours = Math.max(1, Math.min(168, Number(opts.intervalHours) || 12));
    scheduleConfig = {
      ...scheduleConfig,
      enabled,
      intervalHours,
      channelId: opts.channelId ? Number(opts.channelId) : scheduleConfig.channelId,
      category: opts.category || scheduleConfig.category,
      regionCode: opts.regionCode || scheduleConfig.regionCode,
      format: opts.format || scheduleConfig.format,
      language: opts.language || scheduleConfig.language,
      voiceGender: opts.voiceGender || scheduleConfig.voiceGender,
      visualStyle: opts.visualStyle || scheduleConfig.visualStyle,
      privacyStatus: opts.privacyStatus || scheduleConfig.privacyStatus,
      autoPublish: opts.autoPublish !== undefined ? Boolean(opts.autoPublish) : scheduleConfig.autoPublish,
      nextRunAt: enabled ? new Date(Date.now() + intervalHours * 3600 * 1000).toISOString() : null,
    };

    if (enabled) {
      const intervalMs = intervalHours * 3600 * 1000;
      schedulerTimer = setInterval(async () => {
        scheduleConfig.lastRunAt = new Date().toISOString();
        scheduleConfig.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
        try {
          const ch = getChannelRaw(scheduleConfig.channelId);
          await runPipeline({
            channelId: scheduleConfig.channelId,
            category: scheduleConfig.category,
            regionCode: scheduleConfig.regionCode,
            format: scheduleConfig.format,
            language: scheduleConfig.language,
            voiceGender: scheduleConfig.voiceGender,
            visualStyle: scheduleConfig.visualStyle,
            privacyStatus: scheduleConfig.privacyStatus,
            autoPublish:
              scheduleConfig.autoPublish && youtubeUploadService.isConfigured(ch?.youtube_refresh_token || ''),
          });
        } catch (err) {
          console.warn('[AutoPilot] Scheduled run error:', err.message);
        }
      }, intervalMs);
      schedulerTimer.unref?.();
    }

    return getScheduleStatus();
  }

  return {
    listChannels,
    createChannel,
    deleteChannel,
    listJobs,
    getJob,
    deleteJob,
    publishJob,
    runPipeline,
    getScheduleStatus,
    configureSchedule,
  };
}
