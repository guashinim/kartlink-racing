import React from 'react';

type GenericProps = Record<string, unknown> & { children?: React.ReactNode };

const makeHost = (tag: string) => {
  const Component: React.FC<GenericProps> = ({ children, ...props }) =>
    React.createElement(tag, props, children);
  Component.displayName = tag;
  return Component;
};

export const View = makeHost('View');
export const Text = makeHost('Text');
export const Pressable = makeHost('Pressable');
export const ScrollView = makeHost('ScrollView');
export const SafeAreaView = makeHost('SafeAreaView');
export const TextInput = makeHost('TextInput');

export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
};

export const Platform = {
  OS: 'android',
  select: <T,>(obj: { android?: T; default?: T }): T | undefined => obj.android ?? obj.default,
};
