import { Op, QueryTypes, WhereOptions } from 'sequelize';
import { Request } from 'express';
import { ServerErrorLog, sequelize } from '../models';
import type { ErrorLogListQuery, ErrorLogDeleteQuery } from '../validation/errorLogSchemas';

function parsePagination(query: ErrorLogListQuery) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50));
  return { page, pageSize, offset: (page - 1) * pageSize, limit: pageSize };
}

function serializeErrorLog(log: ServerErrorLog) {
  return {
    id: log.id,
    restaurantId: log.restaurantId,
    method: log.method,
    path: log.path,
    statusCode: log.statusCode,
    errorType: log.errorType,
    message: log.message,
    stack: log.stack,
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
  };
}

/**
 * Fire-and-forget persistence of one error row - called from
 * middleware/errorHandler.ts's catch-all branch (any non-ApiError/ZodError
 * error, plus any ApiError with status >= 500). Deliberately swallows its own
 * failures (and logs them separately) so that a DB hiccup while *logging* an
 * error can never mask or replace the real error response already sent to
 * the client.
 */
export async function recordError(
  req: Pick<Request, 'method' | 'originalUrl'>,
  restaurantId: string | null,
  statusCode: number,
  err: unknown,
): Promise<void> {
  try {
    const errorType = err instanceof Error ? err.constructor.name : typeof err;
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack ?? null : null;

    await ServerErrorLog.create({
      restaurantId,
      method: req.method,
      path: req.originalUrl,
      statusCode,
      errorType,
      message: message.slice(0, 5000),
      stack,
    });
  } catch (persistErr) {
    // eslint-disable-next-line no-console
    console.error('Failed to persist server error log:', persistErr);
  }
}

export async function listErrorLogs(restaurantId: string, query: ErrorLogListQuery) {
  const { page, pageSize, offset, limit } = parsePagination(query);

  const term = query.search?.trim();
  const createdAtRange: { [Op.gte]?: Date; [Op.lte]?: Date } = {};
  if (query.from) createdAtRange[Op.gte] = new Date(query.from);
  if (query.to) createdAtRange[Op.lte] = new Date(query.to);

  const where: WhereOptions = {
    restaurantId,
    ...(term
      ? {
          [Op.or]: [
            { path: { [Op.iLike]: `%${term}%` } },
            { errorType: { [Op.iLike]: `%${term}%` } },
            { message: { [Op.iLike]: `%${term}%` } },
          ],
        }
      : {}),
    ...(query.from || query.to ? { createdAt: createdAtRange } : {}),
  };

  const { rows, count } = await ServerErrorLog.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    offset,
    limit,
  });

  return {
    errorLogs: rows.map(serializeErrorLog),
    pagination: { page, pageSize, total: count, totalPages: Math.max(1, Math.ceil(count / pageSize)) },
  };
}

export async function getErrorLogStats(restaurantId: string) {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [errorsLast24h, lastError, mostCommon] = await Promise.all([
    ServerErrorLog.count({ where: { restaurantId, createdAt: { [Op.gte]: since24h } } }),
    ServerErrorLog.findOne({ where: { restaurantId }, order: [['createdAt', 'DESC']] }),
    // Raw query (rather than a Sequelize findAll+group) to sidestep the
    // attribute-name-vs-underscored-column-name translation ambiguity that
    // `group`/`fn`/`col` have with each other - a plain, unambiguous SQL
    // aggregate is simpler and easier to get right here.
    sequelize.query<{ error_type: string; count: string }>(
      'SELECT error_type, COUNT(*) AS count FROM server_error_logs WHERE restaurant_id = :restaurantId GROUP BY error_type ORDER BY count DESC LIMIT 1',
      { type: QueryTypes.SELECT, replacements: { restaurantId } },
    ),
  ]);

  return {
    errorsLast24h,
    lastErrorAt: lastError ? lastError.createdAt.toISOString() : null,
    mostCommonErrorType: mostCommon[0]?.error_type ?? null,
  };
}

export async function deleteOldErrorLogs(restaurantId: string, query: ErrorLogDeleteQuery): Promise<{ deleted: number }> {
  const olderThanDays = query.olderThanDays ?? 30;
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

  const deleted = await ServerErrorLog.destroy({
    where: { restaurantId, createdAt: { [Op.lt]: cutoff } },
  });

  return { deleted };
}
