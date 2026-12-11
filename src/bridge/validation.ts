import type { LoopStatus, ObjectPath } from "../mpris/types.ts";

export function isRecord(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === "object"
        && value !== null
        && !Array.isArray(value)
    );
}

export function isSafeInteger(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value);
}

export function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function isString(value: unknown): value is string {
    return typeof value === "string";
}

function isBoolean(value: unknown): value is boolean {
    return typeof value === "boolean";
}

function isObjectPath(value: unknown): value is ObjectPath {
    if (typeof value !== "string") {
        return false;
    }

    if (value === "/") {
        return true;
    }

    return value.startsWith("/")
        && value.slice(1).split("/").every(
            part => part.length > 0
                && !/[^a-zA-Z0-9_]/.test(part)
        );
}

function isLoopStatus(value: unknown): value is LoopStatus {
    return (
        value === "None"
        || value === "Track"
        || value === "Playlist"
    );
}

type Validator<T> = (value: unknown) => value is T;

type ArgumentSchema = Record<string, Validator<unknown>>;

const requestSchemas = {
    Raise: {},
    Quit: {},

    Play: {},
    Pause: {},
    PlayPause: {},
    Next: {},
    Previous: {},
    Stop: {},

    Seek: {
        offset: isSafeInteger
    },
    SetPosition: {
        trackId: isObjectPath,
        position: isSafeInteger
    },
    OpenUri: {
        uri: isString
    },

    SetFullscreen: {
        fullscreen: isBoolean
    },
    SetRate: {
        rate: isFiniteNumber
    },
    SetVolume: {
        volume: isFiniteNumber
    },
    SetLoopStatus: {
        loopStatus: isLoopStatus
    },
    SetShuffle: {
        shuffle: isBoolean
    }
} satisfies Record<string, ArgumentSchema>;

type RequestSchemas = typeof requestSchemas;

type RequestName = keyof RequestSchemas;

type Validated<V> = V extends Validator<infer T> ? T : never;

/** Request from MPRIS to Firefox. */
export type MprisRequest = {
    [M in RequestName]: {
        readonly method: M;
    } & {
        readonly [K in keyof RequestSchemas[M]]: Validated<RequestSchemas[M][K]>;
    }
}[RequestName];

function isRequestName(value: unknown): value is RequestName {
    return (
        typeof value === "string"
        && Object.hasOwn(requestSchemas, value)
    );
}

export function isMprisRequest(value: unknown): value is MprisRequest {
    if (!isRecord(value) || !isRequestName(value.method)) {
        return false;
    }

    const schema: ArgumentSchema = requestSchemas[value.method];

    return Object.entries(schema).every(
        ([key, validate]) => Object.hasOwn(value, key) && validate(value[key])
    );
}
