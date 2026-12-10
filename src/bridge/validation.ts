import type { ObjectPath } from "../mpris/types.ts";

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

type Validator<T> = (value: unknown) => value is T;

type ArgumentSchema = Record<string, Validator<unknown>>;

const methodSchemas = {
    Play: {},
    Pause: {},
    PlayPause: {},
    Next: {},
    Previous: {},
    Stop: {},
    Raise: {},
    Seek: {
        offset: isSafeInteger
    },
    SetPosition: {
        trackId: isObjectPath,
        position: isSafeInteger
    }
} satisfies Record<string, ArgumentSchema>;

type MethodSchemas = typeof methodSchemas;

type MethodName = keyof MethodSchemas;

type Validated<V> = V extends Validator<infer T> ? T : never;

export type NativeMethodCall = {
    [M in MethodName]: {
        readonly method: M;
    } & {
        readonly [K in keyof MethodSchemas[M]]: Validated<MethodSchemas[M][K]>;
    }
}[MethodName];

function isMethodName(value: unknown): value is MethodName {
    return (
        typeof value === "string"
        && Object.hasOwn(methodSchemas, value)
    );
}

export function isNativeMethodCall(value: unknown): value is NativeMethodCall {
    if (!isRecord(value) || !isMethodName(value.method)) {
        return false;
    }

    const schema: ArgumentSchema = methodSchemas[value.method];

    return Object.entries(schema).every(
        ([key, validate]) => Object.hasOwn(value, key) && validate(value[key])
    );
}
