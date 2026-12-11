import { z } from 'zod';
import {
  CARD_DECK,
  LIMITS,
  type ApiError,
} from '../../shared/protocol';

/**
 * Strips ASCII control characters, collapses line breaks/tabs into spaces,
 * and trims outer whitespace.
 */
function sanitizeText(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

const sessionIdSchema = z
  .string({
    required_error: 'Отсутствует идентификатор сессии.',
    invalid_type_error: 'Идентификатор сессии должен быть строкой.',
  })
  .trim()
  .uuid('Некорректный идентификатор сессии.');

const nicknameSchema = z
  .string({
    required_error: 'Введите имя.',
    invalid_type_error: 'Имя должно быть строкой.',
  })
  .max(200, 'Слишком длинное значение имени.')
  .transform(sanitizeText)
  .pipe(
    z
      .string()
      .min(
        LIMITS.NICKNAME_MIN,
        `Имя должно содержать от ${LIMITS.NICKNAME_MIN} до ${LIMITS.NICKNAME_MAX} символов.`,
      )
      .max(
        LIMITS.NICKNAME_MAX,
        `Имя должно содержать от ${LIMITS.NICKNAME_MIN} до ${LIMITS.NICKNAME_MAX} символов.`,
      ),
  );

const roomCodeSchema = z
  .string({
    required_error: 'Введите код комнаты.',
    invalid_type_error: 'Код комнаты должен быть строкой.',
  })
  .max(32, 'Некорректный код комнаты.')
  .trim()
  .regex(
    /^[A-Z0-9]{6}$/,
    `Код комнаты должен состоять из ${LIMITS.ROOM_CODE_LENGTH} заглавных латинских букв и цифр.`,
  );

const taskTitleSchema = z
  .string({
    required_error: 'Укажите название задачи.',
    invalid_type_error: 'Название задачи должно быть строкой.',
  })
  .max(500, 'Слишком длинное название задачи.')
  .transform(sanitizeText)
  .pipe(
    z
      .string()
      .max(
        LIMITS.TASK_TITLE_MAX,
        `Название задачи не может превышать ${LIMITS.TASK_TITLE_MAX} символов.`,
      ),
  );

const roleSchema = z.enum(['player', 'spectator'], {
  errorMap: () => ({ message: 'Некорректная роль участника.' }),
});

const cardSchema = z
  .enum(CARD_DECK, {
    errorMap: () => ({ message: 'Выбрана недопустимая карта.' }),
  })
  .nullable();

export const createRoomSchema = z.object({
  sessionId: sessionIdSchema,
  nickname: nicknameSchema,
  role: roleSchema.optional().default('player'),
});

export const joinRoomSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  nickname: nicknameSchema,
  role: roleSchema.optional(),
});

export const roomActionSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
});

export const voteSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  card: cardSchema,
});

export const updateTaskSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  taskTitle: taskTitleSchema,
});

export const toggleRoleSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  role: roleSchema,
});

export const toggleAutoRevealSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  enabled: z.boolean({
    required_error: 'Укажите состояние авто-вскрытия.',
    invalid_type_error: 'Состояние авто-вскрытия должно быть логическим значением.',
  }),
});

export const toggleBotsSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  enabled: z.boolean({
    required_error: 'Укажите состояние демо-ботов.',
    invalid_type_error: 'Состояние демо-ботов должно быть логическим значением.',
  }),
});

export const toggleKeepTaskSchema = z.object({
  roomCode: roomCodeSchema,
  sessionId: sessionIdSchema,
  enabled: z.boolean({
    required_error: 'Укажите настройку сохранения задачи.',
    invalid_type_error: 'Настройка сохранения задачи должна быть логическим значением.',
  }),
});

export type ValidatedCreateRoom = z.infer<typeof createRoomSchema>;
export type ValidatedJoinRoom = z.infer<typeof joinRoomSchema>;
export type ValidatedRoomAction = z.infer<typeof roomActionSchema>;
export type ValidatedVote = z.infer<typeof voteSchema>;
export type ValidatedUpdateTask = z.infer<typeof updateTaskSchema>;
export type ValidatedToggleRole = z.infer<typeof toggleRoleSchema>;
export type ValidatedToggleAutoReveal = z.infer<typeof toggleAutoRevealSchema>;
export type ValidatedToggleBots = z.infer<typeof toggleBotsSchema>;
export type ValidatedToggleKeepTask = z.infer<typeof toggleKeepTaskSchema>;

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export function validatePayload<T extends z.ZodTypeAny>(
  schema: T,
  rawPayload: unknown,
): ValidationResult<z.infer<T>> {
  const parsed = schema.safeParse(rawPayload);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstIssue?.message ?? 'Некорректные данные запроса.',
      },
    };
  }

  return { ok: true, data: parsed.data };
}
