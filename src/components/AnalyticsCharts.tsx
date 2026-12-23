'use client';

import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  Cell,
} from 'recharts';
import type { DifficultyStat, TopicStat } from '@/types/portal';

const TOOLTIP_STYLE = {
  backgroundColor: '#fffaf2',
  border: '1px solid #ebe1d1',
  borderRadius: '12px',
  color: '#1e1813',
  fontSize: '12px',
};

export function TrendAreaChart({
  data,
}: {
  data: Array<{ shortTitle: string; percentage: number; accuracy: number }>;
}) {
  if (!data.length) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-slate-500">
        No quiz attempts available yet.
      </div>
    );
  }
  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#e9a24c" stopOpacity={0.42} />
              <stop offset="95%" stopColor="#e9a24c" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5dacb" />
          <XAxis dataKey="shortTitle" stroke="#6f6358" fontSize={11} tickLine={false} />
          <YAxis domain={[0, 100]} stroke="#6f6358" fontSize={11} tickLine={false} unit="%" />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Area
            type="monotone"
            dataKey="percentage"
            name="Score %"
            stroke="#c98528"
            strokeWidth={2.5}
            fill="url(#scoreGrad)"
          />
          <Area
            type="monotone"
            dataKey="accuracy"
            name="Accuracy %"
            stroke="#1f1914"
            strokeWidth={1.8}
            fill="transparent"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TopicAccuracyChart({ topics }: { topics: TopicStat[] }) {
  if (!topics.length) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-slate-500">
        Complete assessments to visualize topic accuracy.
      </div>
    );
  }
  const chartData = topics.slice(0, 10).map((t) => ({
    name: t.topic.length > 18 ? `${t.topic.slice(0, 16)}…` : t.topic,
    fullName: t.topic,
    accuracy: t.accuracy,
  }));

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 18, left: 6, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5dacb" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} stroke="#6f6358" fontSize={11} unit="%" />
          <YAxis
            type="category"
            dataKey="name"
            stroke="#4a4037"
            fontSize={11}
            width={125}
            tickLine={false}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(val) => [`${val}%`, 'Accuracy']}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
          />
          <Bar dataKey="accuracy" radius={[0, 6, 6, 0]} barSize={16}>
            {chartData.map((entry, idx) => (
              <Cell
                key={idx}
                fill={
                  entry.accuracy >= 75
                    ? '#047857'
                    : entry.accuracy >= 55
                      ? '#c98528'
                      : '#be123c'
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DifficultyAccuracyChart({ stats }: { stats: DifficultyStat[] }) {
  const data = stats.map((s) => ({
    level: s.difficulty.charAt(0).toUpperCase() + s.difficulty.slice(1),
    accuracy: s.accuracy,
    avgTime: s.averageTimeSeconds,
  }));
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5dacb" vertical={false} />
          <XAxis dataKey="level" stroke="#4a4037" fontSize={12} tickLine={false} />
          <YAxis domain={[0, 100]} stroke="#6f6358" fontSize={11} unit="%" />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Bar dataKey="accuracy" name="Accuracy %" radius={[8, 8, 0, 0]} barSize={42}>
            {data.map((entry, i) => (
              <Cell
                key={i}
                fill={entry.level === 'Easy' ? '#047857' : entry.level === 'Medium' ? '#c98528' : '#1f1914'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function QuizComparisonChart({
  data,
}: {
  data: Array<{ shortTitle: string; subject: string; avgPercentage: number; attempts: number }>;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5dacb" vertical={false} />
          <XAxis dataKey="shortTitle" stroke="#4a4037" fontSize={11} tickLine={false} />
          <YAxis domain={[0, 100]} stroke="#6f6358" fontSize={11} unit="%" />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value, name) => [name === 'Average %' ? `${value}%` : value, name]}
          />
          <Bar dataKey="avgPercentage" name="Average %" radius={[8, 8, 0, 0]} barSize={32}>
            {data.map((entry, i) => (
              <Cell key={i} fill={entry.subject === 'git' ? '#c98528' : '#1f1914'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
