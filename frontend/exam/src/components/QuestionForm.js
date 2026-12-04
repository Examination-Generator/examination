import React, { useState, useCallback, useRef } from 'react';
import RichTextEditor from './RichTextEditor';
import QuestionFlags from './QuestionFlags';
import SymbolPicker from './SymbolPicker';
import FractionModal from './FractionModal';
import TableMatrixModal from './TableMatrixModal';
import FormulaModal from './FormulaModal';
import GraphModal from './GraphModal';
import LinesModal from './LinesModal';
import WorkingSpaceModal from './WorkingSpaceModal';
import ColumnsModal from './ColumnsModal';
import BracketModal from './BracketModal';
import TreeModal from './TreeModal';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { useError } from '../contexts/ErrorContext';
import { renderTextWithImages } from '../utils/renderTextWithImages';
import { createFormulaToken } from '../utils/formula';
import { MAX_GRAPH_BOXES_X, MAX_GRAPH_BOXES_Y } from '../hooks/useDrawing';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:8000/api';

export default function QuestionForm({
    // Subject selection ids
    selectedSubject,
    selectedPaper,
    selectedTopic,
    selectedSection,
    selectedSubjectId,
    selectedPaperId,
    selectedTopicId,
    selectedSectionId,
    formState,
    onSubmitSuccess,
    bulkMode,
    currentBulkIndex,
    totalBulkQuestions,
}) {
    const { showError, showSuccess } = useError();

    const {
        questionText, setQuestionText,
        answerText, setAnswerText,
        marks, setMarks,
        isQuestionActive, setIsQuestionActive,
        isNested, setIsNested,
        isEssayQuestion, setIsEssayQuestion,
        isGraphQuestion, setIsGraphQuestion,
        isMapQuestion, setIsMapQuestion,
        isMcqQuestion, setIsMcqQuestion,
        questionInlineImages, setQuestionInlineImages,
        answerInlineImages, setAnswerInlineImages,
        questionImagePositions, setQuestionImagePositions,
        answerImagePositions, setAnswerImagePositions,
        questionAnswerLines, setQuestionAnswerLines,
        answerAnswerLines, setAnswerAnswerLines,
        questionWorkingSpaces, setQuestionWorkingSpaces,
        answerWorkingSpaces, setAnswerWorkingSpaces,
        questionTextareaRef,
        answerTextareaRef,
        resetForm,
    } = formState;

    // Local UI state
    const [showQuestionDraw, setShowQuestionDraw] = useState(false);
    const [showAnswerDraw, setShowAnswerDraw] = useState(false);
    const [showSymbolPicker, setShowSymbolPicker] = useState(false);
    const [symbolTarget, setSymbolTarget] = useState('question');
    const [showFractionModal, setShowFractionModal] = useState(false);
    const [fractionTarget, setFractionTarget] = useState(null);
    const [showFormulaModal, setShowFormulaModal] = useState(false);
    const [formulaTarget, setFormulaTarget] = useState('question');
    const [showTableModal, setShowTableModal] = useState(false);
    const [tableTarget, setTableTarget] = useState(null);
    const [tableType, setTableType] = useState('table');
    const [showGraphModal, setShowGraphModal] = useState(false);
    const [graphTarget, setGraphTarget] = useState('question');
    const [graphBoxesX, setGraphBoxesX] = useState(MAX_GRAPH_BOXES_X);
    const [graphBoxesY, setGraphBoxesY] = useState(MAX_GRAPH_BOXES_Y);
    const [showLinesModal, setShowLinesModal] = useState(false);
    const [linesTarget, setLinesTarget] = useState('question');
    const [linesConfig, setLinesConfig] = useState({
        numberOfLines: 5,
        lineHeight: 30,
        lineStyle: 'dotted',
        opacity: 0.5,
    });
    const [showWorkingSpaceModal, setShowWorkingSpaceModal] = useState(false);
    const [workingSpaceTarget, setWorkingSpaceTarget] = useState('question');
    const [workingSpaceHeightMm, setWorkingSpaceHeightMm] = useState(50);
    const [showColumnsModal, setShowColumnsModal] = useState(false);

    // Insert text at the answer cursor; `caret` is the cursor offset inside the inserted text.
    const insertIntoAnswer = (text, caret) => {
        const textarea = answerTextareaRef.current;
        if (!textarea) { setAnswerText(previous => previous + text); return; }
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        setAnswerText(textarea.value.substring(0, start) + text + textarea.value.substring(end));
        setTimeout(() => {
            textarea.focus();
            const position = start + (caret ?? text.length);
            textarea.setSelectionRange(position, position);
        }, 0);
    };

    // Column block: any selected text goes into the first column; the other columns start empty.
    const handleColumnsInsert = ({ count, line }) => {
        const textarea = answerTextareaRef.current;
        const selected = textarea ? textarea.value.substring(textarea.selectionStart, textarea.selectionEnd) : '';
        const header = `[COLS:${count}${line ? '|line' : ''}]\n`;
        const columns = [selected, ...Array(count - 1).fill('')];
        insertIntoAnswer(header + columns.join('\n[COL]\n') + '\n[/COLS]', header.length + selected.length);
        setShowColumnsModal(false);
    };
    const [showBracketModal, setShowBracketModal] = useState(false);
    const [showTreeModal, setShowTreeModal] = useState(false);
    const [bracketTarget, setBracketTarget] = useState('question');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const questionVoiceInput = useVoiceInput(
        transcript => setQuestionText(prev => prev + transcript),
        showError,
    );
    const answerVoiceInput = useVoiceInput(
        transcript => setAnswerText(prev => prev + transcript),
        showError,
    );

    // ── Formatting helpers ──────────────────────────────────────────────
    const applyFormatting = useCallback((format, textareaRef, setText) => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = textarea.value.substring(start, end);
        if (!selected) { showError('Please select text to format'); return; }

        const wrapMap = {
            bold: ['**', '**'],
            italic: ['*', '*'],
            underline: ['__', '__'],
            superscript: ['[SUP]', '[/SUP]'],
            subscript: ['[SUB]', '[/SUB]'],
        };
        const [open, close] = wrapMap[format] || ['', ''];
        const formatted = `${open}${selected}${close}`;
        const newText = textarea.value.substring(0, start) + formatted + textarea.value.substring(end);
        setText(newText);
        setTimeout(() => {
            textarea.focus();
            textarea.setSelectionRange(start + formatted.length, start + formatted.length);
        }, 0);
    }, [showError]);

    // ── Symbol insertion
    const insertSymbol = useCallback((symbol, target) => {
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        const textarea = ref.current;
        if (!textarea) { setText(prev => prev + symbol); return; }
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const newText = textarea.value.substring(0, start) + symbol + textarea.value.substring(end);
        setText(newText);
        setTimeout(() => {
            textarea.focus();
            textarea.setSelectionRange(start + symbol.length, start + symbol.length);
        }, 0);
    }, [questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText]);

    // ── Fraction insert 
    const openFraction = useCallback((target) => {
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        setFractionTarget({ ref, setText });
        setShowFractionModal(true);
    }, [questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText]);

    const handleFractionInsert = useCallback(({ whole, numerator, denominator, expression }) => {
        if (!fractionTarget) return;
        const { ref, setText } = fractionTarget;
        const token = expression ? expression : whole?.trim()
            ? `[MIX:${whole.trim()}:${numerator.trim()}:${denominator.trim()}]`
            : `[FRAC:${numerator.trim()}:${denominator.trim()}]`;
        const textarea = ref?.current;
        if (!textarea) { setText(prev => prev + token); }
        else {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            setText(textarea.value.substring(0, start) + token + textarea.value.substring(end));
            setTimeout(() => {
                textarea.focus();
                textarea.setSelectionRange(start + token.length, start + token.length);
            }, 0);
        }
        setShowFractionModal(false);
    }, [fractionTarget]);

    const handleFormulaInsert = useCallback(formula => {
        const ref = formulaTarget === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = formulaTarget === 'question' ? setQuestionText : setAnswerText;
        const token = createFormulaToken(formula);
        const textarea = ref.current;
        if (!textarea) setText(previous => previous + token);
        else {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            setText(textarea.value.substring(0, start) + token + textarea.value.substring(end));
            setTimeout(() => {
                textarea.focus();
                textarea.setSelectionRange(start + token.length, start + token.length);
            }, 0);
        }
        setShowFormulaModal(false);
    }, [formulaTarget, questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText]);

    // ── Table insert
    const openTable = useCallback((target, type) => {
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        setTableTarget({ ref, setText });
        setTableType(type);
        setShowTableModal(true);
    }, [questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText]);

    const handleTableInsert = useCallback(({ rows, cols, data, widths, heights, merged }) => {
        if (!tableTarget) return;
        const { ref, setText } = tableTarget;
        let token = tableType === 'table'
            ? `[TABLE:${rows}x${cols}:${data}${widths ? `:W:${widths}` : ''}${heights ? `:H:${heights}` : ''}${merged ? `:M:${merged}` : ''}]`
            : `[MATRIX:${rows}x${cols}:${data}]`;
        const textarea = ref?.current;
        if (!textarea) { setText(prev => prev + token); }
        else {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            setText(textarea.value.substring(0, start) + token + textarea.value.substring(end));
        }
        setShowTableModal(false);
    }, [tableTarget, tableType]);

    // ── Image upload 
    const handleImageUpload = useCallback((e, target) => {
        const setImages = target === 'question' ? setQuestionInlineImages : setAnswerInlineImages;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        Array.from(e.target.files).forEach(file => {
            if (!file.type.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = ev => {
                const img = {
                    id: Date.now() + Math.random(),
                    url: ev.target.result,
                    name: file.name,
                    width: 300,
                    height: 200,
                };
                setImages(prev => [...prev, img]);
                setText(prev => prev + `\n[IMAGE:${img.id}:${img.width}x${img.height}px]\n`);
            };
            reader.readAsDataURL(file);
        });
    }, [setQuestionInlineImages, setAnswerInlineImages, setQuestionText, setAnswerText]);

    // ── Graph insert
    const handleGraphInsert = useCallback(({ widthCm, heightCm, plotToken }) => {
        const graphId = Date.now() + Math.random();
        const graphToken = plotToken ? `\n${plotToken}\n` : `\n[GRAPH:${graphId}:${widthCm}x${heightCm}cm]\n`;
        if (graphTarget === 'question') {
            setQuestionText(prev => prev + graphToken);
        } else {
            setAnswerText(prev => prev + graphToken);
        }
        setShowGraphModal(false);
        showSuccess('Graph inserted!');
    }, [graphTarget, showSuccess]);

    // ── Drawing save
    const handleDrawSave = useCallback(({ type, imageUrl, width, height, graphBoxesX, graphBoxesY }, target) => {
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        const setImages = target === 'question' ? setQuestionInlineImages : setAnswerInlineImages;

        if (type === 'graph') {
            const id = Date.now() + Math.random();
            setText(prev => prev + `\n[GRAPH:${id}:${graphBoxesX}x${graphBoxesY}cm]\n`);
        } else {
            const img = { id: Date.now() + Math.random(), url: imageUrl, name: `Drawing_${Date.now()}.png`, width, height };
            setImages(prev => [...prev, img]);
            setText(prev => prev + `\n[IMAGE:${img.id}:${img.width}x${img.height}px]\n`);
        }

        if (target === 'question') setShowQuestionDraw(false);
        else setShowAnswerDraw(false);
        showSuccess('Inserted!');
    }, [setQuestionText, setAnswerText, setQuestionInlineImages, setAnswerInlineImages, showSuccess]);

    // ── Answer lines insert 
    const insertLines = useCallback((config, target) => {
        const lineBlock = { id: Date.now() + Math.random(), ...config };
        const setLines = target === 'question' ? setQuestionAnswerLines : setAnswerAnswerLines;
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        setLines(prev => [...prev, lineBlock]);
        const textarea = ref.current;
        const token = `\n[LINES:${lineBlock.id}]\n`;
        if (textarea) {
            const pos = textarea.selectionStart;
            setText(prev => prev.substring(0, pos) + token + prev.substring(pos));
        } else {
            setText(prev => prev + token);
        }
    }, [questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText, setQuestionAnswerLines, setAnswerAnswerLines]);

    // ── Lines modal save handler
    const handleLinesSave = useCallback((config, target) => {
        insertLines(config, target);
        setShowLinesModal(false);
    }, [insertLines]);

    // ── Working space modal save handler
    const handleWorkingSpaceSave = useCallback(({ heightMm }, target) => {
        const spaceBlock = {
            id: Date.now() + Math.random(),
            heightMm,
            targetSection: target,
        };
        const setSpaces = target === 'question' ? setQuestionWorkingSpaces : setAnswerWorkingSpaces;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        setSpaces(prev => [...prev, spaceBlock]);
        const textarea = ref.current;
        const token = `\n[SPACE:${spaceBlock.id}:${heightMm}mm]\n`;
        if (textarea) {
            const cursorPos = textarea.selectionStart;
            const currentText = target === 'question' ? questionText : answerText;
            const textBefore = currentText.substring(0, cursorPos);
            const textAfter = currentText.substring(cursorPos);
            setText(textBefore + token + textAfter);
        } else {
            setText(prev => prev + token);
        }
        setShowWorkingSpaceModal(false);
    }, [questionTextareaRef, answerTextareaRef, questionText, answerText, setQuestionText, setAnswerText, setQuestionWorkingSpaces, setAnswerWorkingSpaces]);

    const handleBracketInsert = useCallback(({ side, shape, height, text, token: customToken }) => {
        const target = bracketTarget;
        const ref = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        const token = customToken || `[BRACKET:${side}|${shape}|${height}|${encodeURIComponent(text)}]`;
        const textarea = ref.current;
        if (textarea) {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            setText(textarea.value.substring(0, start) + token + textarea.value.substring(end));
            setTimeout(() => {
                textarea.focus();
                textarea.setSelectionRange(start + token.length, start + token.length);
            }, 0);
        } else {
            setText(previous => previous + token);
        }
        setShowBracketModal(false);
    }, [bracketTarget, questionTextareaRef, answerTextareaRef, setQuestionText, setAnswerText]);

    // ── Build toolbar props 
    const buildToolbarProps = useCallback((target) => {
        const textareaRef = target === 'question' ? questionTextareaRef : answerTextareaRef;
        const setText = target === 'question' ? setQuestionText : setAnswerText;
        return {
            onImageUpload: e => handleImageUpload(e, target),
            onToggleDraw: () => target === 'question'
                ? setShowQuestionDraw(v => !v)
                : setShowAnswerDraw(v => !v),
            onToggleGraph: () => { 
                setGraphTarget(target);
                setShowGraphModal(true);
            },
            isDrawing: target === 'question' ? showQuestionDraw : showAnswerDraw,
            isGraph: showGraphModal && graphTarget === target,
            onBold: () => applyFormatting('bold', textareaRef, setText),
            onItalic: () => applyFormatting('italic', textareaRef, setText),
            onUnderline: () => applyFormatting('underline', textareaRef, setText),
            onSuperscript: () => applyFormatting('superscript', textareaRef, setText),
            onSubscript: () => applyFormatting('subscript', textareaRef, setText),
            onFormula: () => {
                setFormulaTarget(target);
                setShowFormulaModal(true);
            },
            onFraction: () => openFraction(target),
            onTable: () => openTable(target, 'table'),
            onMatrix: () => openTable(target, 'matrix'),
            onBracket: () => {
                setBracketTarget(target);
                setShowBracketModal(true);
            },
            onTree: () => {
                setBracketTarget(target);
                setShowTreeModal(true);
            },
            onSymbols: () => { setSymbolTarget(target); setShowSymbolPicker(true); },
            onLines: () => {
                setLinesTarget(target);
                setLinesConfig({
                    numberOfLines: 5,
                    lineHeight: 30,
                    lineStyle: 'dotted',
                    opacity: 0.5,
                });
                setShowLinesModal(true);
            },
            onColumns: () => setShowColumnsModal(true),
            onColumnBreak: () => insertIntoAnswer('\n[COL]\n'),
            onSpace: () => {
                setWorkingSpaceTarget(target);
                setWorkingSpaceHeightMm(50);
                setShowWorkingSpaceModal(true);
            },
            onMic: target === 'question'
                ? questionVoiceInput.toggle
                : answerVoiceInput.toggle,
            isListening: target === 'question'
                ? questionVoiceInput.isListening
                : answerVoiceInput.isListening,
        };
    }, [
        questionTextareaRef, answerTextareaRef,
        setQuestionText, setAnswerText,
        showQuestionDraw, showAnswerDraw,
        applyFormatting, openFraction, openTable,
        handleImageUpload, insertLines,
        questionVoiceInput, answerVoiceInput,
    ]);

    // ── Submit 
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!selectedSubject || !selectedPaper) { showError('Please select subject and paper'); return; }
        if (!selectedSubjectId || !selectedPaperId) { showError('Subject or Paper ID missing. Reselect your options.'); return; }
        if (!questionText.trim()) { showError('Please enter the question text'); return; }
        if (!answerText.trim()) { showError('Please enter the answer text'); return; }
        if (!marks || parseInt(marks) <= 0) { showError('Please enter valid marks'); return; }
        if (!selectedTopicId) { showError('Please select a topic'); return; }

        setIsSubmitting(true);
        try {
            const token = localStorage.getItem('token');
            if (!token) { showError('You must be logged in'); return; }

            const payload = {
                subject: selectedSubjectId,
                paper: selectedPaperId,
                topic: selectedTopicId,
                section: selectedSectionId || null,
                question_text: questionText,
                answer_text: answerText,
                marks: parseInt(marks),
                is_nested: isNested,
                is_essay: isEssayQuestion,
                is_graph: isGraphQuestion,
                is_map: isMapQuestion,
                is_mcq: isMcqQuestion,
                is_active: isQuestionActive,
                question_inline_images: questionInlineImages,
                answer_inline_images: answerInlineImages,
                question_image_positions: questionImagePositions,
                answer_image_positions: answerImagePositions,
                question_answer_lines: questionAnswerLines,
                answer_answer_lines: answerAnswerLines,
                question_working_spaces: questionWorkingSpaces,
                answer_working_spaces: answerWorkingSpaces,
            };

            const response = await fetch(`${API_URL}/questions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify(payload),
            });

            const result = await response.json();
            if (response.ok && result.success) {
                showSuccess('Question saved successfully!');
                if (!bulkMode) {
                    resetForm();
                }
                onSubmitSuccess?.(result.data);
            } else {
                showError(`Failed to save: ${result.message || 'Unknown error'}`);
            }
        } catch (err) {
            showError('Error submitting question. Check your connection.');
        } finally {
            setIsSubmitting(false);
        }
    };

    // ── Render content function 
    const renderContent = useCallback((text, images, positions, lines, onRemoveImg, onRemoveLines, section) => {
        return renderTextWithImages(text, images, positions, lines, onRemoveImg, onRemoveLines, 'preview');
    }, []);

    return (
        <>
            {/* Modals */}
            <FormulaModal
                open={showFormulaModal}
                onClose={() => setShowFormulaModal(false)}
                onInsert={handleFormulaInsert}
            />
            <FractionModal
                open={showFractionModal}
                onClose={() => setShowFractionModal(false)}
                onInsert={handleFractionInsert}
            />
            <TableMatrixModal
                open={showTableModal}
                onClose={() => setShowTableModal(false)}
                onInsert={handleTableInsert}
                type={tableType}
            />
            <GraphModal
                open={showGraphModal}
                onClose={() => setShowGraphModal(false)}
                onSave={({ graphBoxesX, graphBoxesY, plotToken }) => handleGraphInsert({ widthCm: graphBoxesX, heightCm: graphBoxesY, plotToken })}
                section={graphTarget}
                graphBoxesX={graphBoxesX}
                setGraphBoxesX={setGraphBoxesX}
                graphBoxesY={graphBoxesY}
                setGraphBoxesY={setGraphBoxesY}
            />
            <LinesModal
                open={showLinesModal}
                onClose={() => setShowLinesModal(false)}
                onSave={handleLinesSave}
                targetSection={linesTarget}
                config={linesConfig}
                setConfig={setLinesConfig}
            />
            <ColumnsModal
                open={showColumnsModal}
                onClose={() => setShowColumnsModal(false)}
                onInsert={handleColumnsInsert}
            />
            <WorkingSpaceModal
                open={showWorkingSpaceModal}
                onClose={() => setShowWorkingSpaceModal(false)}
                onSave={handleWorkingSpaceSave}
                targetSection={workingSpaceTarget}
                heightMm={workingSpaceHeightMm}
                setHeightMm={setWorkingSpaceHeightMm}
            />
            <BracketModal
                open={showBracketModal}
                onClose={() => setShowBracketModal(false)}
                onInsert={handleBracketInsert}
            />
            <TreeModal
                open={showTreeModal}
                onClose={() => setShowTreeModal(false)}
                onInsert={({ token }) => { handleBracketInsert({ token }); setShowTreeModal(false); }}
            />
            {showSymbolPicker && (
                <SymbolPicker
                    onInsert={symbol => insertSymbol(symbol, symbolTarget)}
                    onClose={() => setShowSymbolPicker(false)}
                    targetType={symbolTarget}
                />
            )}

            <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-bold text-gray-800 mb-4">
                    Question Entry
                    {bulkMode && ` (${currentBulkIndex + 1} of ${totalBulkQuestions})`}
                </h2>

                {/* Question editor */}
                <RichTextEditor
                    text={questionText}
                    onTextChange={setQuestionText}
                    inlineImages={questionInlineImages}
                    imagePositions={questionImagePositions}
                    answerLines={questionAnswerLines}
                    workingSpaces={questionWorkingSpaces}
                    toolbarProps={buildToolbarProps('question')}
                    showDraw={showQuestionDraw}
                    onDrawSave={result => handleDrawSave(result, 'question')}
                    onDrawClose={() => setShowQuestionDraw(false)}
                    renderContent={renderContent}
                    section="question"
                    placeholder="Start typing your question here..."
                    textareaRef={questionTextareaRef}
                    onRemoveImage={id => {
                        setQuestionInlineImages(prev => prev.filter(img => img.id !== id));
                        setQuestionText(prev => prev.replace(new RegExp(`\\[IMAGE:${id}:\\d+x\\d+px\\]`, 'g'), ''));
                    }}
                    onRemoveLines={id => {
                        setQuestionAnswerLines(prev => prev.filter(l => l.id !== id));
                        setQuestionText(prev => prev.replace(`[LINES:${id}]`, ''));
                    }}
                />

                {/* Answer editor */}
                <RichTextEditor
                    text={answerText}
                    onTextChange={setAnswerText}
                    inlineImages={answerInlineImages}
                    imagePositions={answerImagePositions}
                    answerLines={answerAnswerLines}
                    workingSpaces={answerWorkingSpaces}
                    toolbarProps={buildToolbarProps('answer')}
                    showDraw={showAnswerDraw}
                    onDrawSave={result => handleDrawSave(result, 'answer')}
                    onDrawClose={() => setShowAnswerDraw(false)}
                    renderContent={renderContent}
                    section="answer"
                    placeholder="Start with 'Solution:' or 'Answer:'..."
                    textareaRef={answerTextareaRef}
                    onRemoveImage={id => {
                        setAnswerInlineImages(prev => prev.filter(img => img.id !== id));
                        setAnswerText(prev => prev.replace(new RegExp(`\\[IMAGE:${id}:\\d+x\\d+px\\]`, 'g'), ''));
                    }}
                    onRemoveLines={id => {
                        setAnswerAnswerLines(prev => prev.filter(l => l.id !== id));
                        setAnswerText(prev => prev.replace(`[LINES:${id}]`, ''));
                    }}
                />

                {/* Marks */}
                <div className="mb-6">
                    <label className="block text-sm font-bold text-gray-700 mb-2">Marks *</label>
                    <input
                        type="number"
                        value={marks}
                        onChange={e => setMarks(e.target.value)}
                        className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                        placeholder="Enter marks"
                        min="1"
                        required
                    />
                </div>

                {/* Flags */}
                <QuestionFlags
                    isQuestionActive={isQuestionActive} setIsQuestionActive={setIsQuestionActive}
                    isNested={isNested} setIsNested={setIsNested}
                    isEssayQuestion={isEssayQuestion} setIsEssayQuestion={setIsEssayQuestion}
                    isGraphQuestion={isGraphQuestion} setIsGraphQuestion={setIsGraphQuestion}
                    isMapQuestion={isMapQuestion} setIsMapQuestion={setIsMapQuestion}
                    isMcqQuestion={isMcqQuestion} setIsMcqQuestion={setIsMcqQuestion}
                />

                {/* Submit */}
                <button
                    type="submit"
                    disabled={!selectedSubject || !selectedPaper || isSubmitting}
                    className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-3 px-6 rounded-lg transition shadow-md disabled:bg-gray-400 disabled:cursor-not-allowed"
                >
                    {isSubmitting
                        ? 'Saving...'
                        : bulkMode
                            ? `Save & Load Next (${currentBulkIndex + 1}/${totalBulkQuestions})`
                            : isQuestionActive
                                ? 'Submit Active Question'
                                : 'Save Inactive Question'}
                </button>
            </form>
        </>
    );
}