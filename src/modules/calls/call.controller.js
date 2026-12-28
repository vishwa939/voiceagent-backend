import { getCallRecordById, listCallRecords } from "./call.service.js";

export const handleListCalls = async (_req, res, next) => {
  try {
    const calls = await listCallRecords();
    const totalCalls = calls.length;
    const resolvedCount = calls.filter(
      (c) => c.resolution_status === "RESOLVED"
    ).length;
    const handoffCount = calls.filter((c) => c.handed_off_to_human).length;
    const avgQualityScore =
      totalCalls > 0
        ? Math.round(
            calls.reduce((sum, c) => sum + (c.quality_score?.overall || 0), 0) /
              totalCalls
          )
        : 0;

    res.json({
      success: true,
      summary: {
        totalCalls,
        resolvedCount,
        handoffCount,
        avgQualityScore,
      },
      data: calls,
    });
  } catch (err) {
    next(err);
  }
};

export const handleGetCallById = async (req, res, next) => {
  try {
    const call = await getCallRecordById(req.params.id);
    res.json({ success: true, data: call });
  } catch (err) {
    next(err);
  }
};
