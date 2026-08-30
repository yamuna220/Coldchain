classdef ColdChainApp < matlab.apps.AppBase

    % Properties that correspond to app components
    properties (Access = public)
        UIFigure             matlab.ui.Figure
        GridLayout           matlab.ui.container.GridLayout
        ControlPanel         matlab.ui.container.Panel
        TemperatureSlider    matlab.ui.control.Slider
        SliderLabel          matlab.ui.control.Label
        CurrentTempLabel     matlab.ui.control.Label
        Lamp                 matlab.ui.control.Lamp
        StatusLabel          matlab.ui.control.Label
        ResetBatchButton     matlab.ui.control.Button
        UIAxesTemp           matlab.ui.control.UIAxes
        UIAxesDamage         matlab.ui.control.UIAxes
        UIAxesViability      matlab.ui.control.UIAxes
    end

    % Private properties for state tracking
    properties (Access = private)
        s                   % State structure
        Tlog = []           % Temperature history
        Dlog = []           % Damage history
    end

    methods (Access = private)

        % Reset batch state
        function resetBatch(app)
            app.s = initState();
            app.s.Tref = 25; 
            app.s.DMAX = 20;   % Demo values — fires quickly for interactive demo
            app.Tlog = [];
            app.Dlog = [];
            
            % Reset UI controls
            app.TemperatureSlider.Value = 4;
            app.CurrentTempLabel.Text = 'Current: 4.0 °C';
            app.Lamp.Color = [0.15 0.7 0.15]; % Green
            app.StatusLabel.Text = sprintf('VIABLE — %.0f%%', app.s.viability);
            app.StatusLabel.FontColor = [0.0 0.5 0.0];
            
            % Reset plots
            cla(app.UIAxesTemp);
            cla(app.UIAxesDamage);
            cla(app.UIAxesViability);
            grid(app.UIAxesTemp, 'on');
            grid(app.UIAxesDamage, 'on');
            grid(app.UIAxesViability, 'on');
            yline(app.UIAxesTemp, app.s.Tref, '--r', 'T_{ref} (25°C)');
            yline(app.UIAxesDamage, app.s.DMAX, '--r', 'D_{MAX}');
            yline(app.UIAxesViability, 50, '--r', 'Threshold (50%)');
        end

        % Value changed function: TemperatureSlider
        function TemperatureSliderValueChanged(app, ~)
            T = app.TemperatureSlider.Value;
            app.CurrentTempLabel.Text = sprintf('Current: %.1f °C', T);
            
            % Apply model step
            app.s = stepDamage(app.s, T, 1);
            app.Tlog(end+1) = T;
            app.Dlog(end+1) = app.s.damage;

            % Update plots
            plot(app.UIAxesTemp, app.Tlog, 'b-', 'LineWidth', 1.8);
            yline(app.UIAxesTemp, app.s.Tref, '--r', 'T_{ref}');
            grid(app.UIAxesTemp, 'on');
            app.UIAxesTemp.Title.String = 'Temperature (°C)';

            plot(app.UIAxesDamage, app.Dlog, 'm-', 'LineWidth', 1.8);
            yline(app.UIAxesDamage, app.s.DMAX, '--r', 'D_{MAX}');
            grid(app.UIAxesDamage, 'on');
            app.UIAxesDamage.Title.String = 'Damage Points';

            viabLog = max(0, 100 - 100 * app.Dlog / app.s.DMAX);
            plot(app.UIAxesViability, viabLog, 'Color', [0.1 0.6 0.2], 'LineWidth', 1.8);
            yline(app.UIAxesViability, 50, '--r', 'Spoil Limit');
            grid(app.UIAxesViability, 'on');
            app.UIAxesViability.Title.String = 'Viability (%)';
            app.UIAxesViability.YLim = [0 105];

            % Latch display update
            if app.s.spoiled
                app.Lamp.Color = [0.9 0.1 0.1]; % Red
                app.StatusLabel.Text = 'BATCH COMPROMISED — DO NOT USE';
                app.StatusLabel.FontColor = [0.85 0.0 0.0];
            else
                app.Lamp.Color = [0.15 0.7 0.15]; % Green
                app.StatusLabel.Text = sprintf('VIABLE — %.0f%%', app.s.viability);
                app.StatusLabel.FontColor = [0.0 0.5 0.0];
            end
        end

        % Button pushed function: ResetBatchButton
        function ResetBatchButtonPushed(app, ~)
            app.resetBatch();
        end
    end

    % App initialization and construction
    methods (Access = private)

        % Create UIFigure and components
        function createComponents(app)
            % Create UIFigure
            app.UIFigure = uifigure('Visible', 'off');
            app.UIFigure.Position = [100 100 850 600];
            app.UIFigure.Name = 'ColdChain AUC — Interactive Viability Demo';
            app.UIFigure.Color = [0.96 0.97 0.98];

            % Create GridLayout (2 columns: left controls, right plots)
            app.GridLayout = uigridlayout(app.UIFigure, [1 2]);
            app.GridLayout.ColumnWidth = {260, '1x'};
            app.GridLayout.RowHeight = {'1x'};

            % Control Panel
            app.ControlPanel = uipanel(app.GridLayout);
            app.ControlPanel.Title = 'Vaccine Cold Chain Controller';
            app.ControlPanel.FontSize = 13;
            app.ControlPanel.FontWeight = 'bold';
            app.ControlPanel.BackgroundColor = [1 1 1];
            app.ControlPanel.Layout.Row = 1;
            app.ControlPanel.Layout.Column = 1;

            % Panel Layout
            panelGrid = uigridlayout(app.ControlPanel, [8 1]);
            panelGrid.RowHeight = {25, 45, 25, 30, 45, 40, '1x', 45};
            panelGrid.Padding = [12 12 12 12];

            % Slider Label
            app.SliderLabel = uilabel(panelGrid);
            app.SliderLabel.Text = 'Set Chamber Temp (-10°C to 40°C):';
            app.SliderLabel.FontWeight = 'bold';

            % Temperature Slider
            app.TemperatureSlider = uislider(panelGrid);
            app.TemperatureSlider.Limits = [-10 40];
            app.TemperatureSlider.Value = 4;
            app.TemperatureSlider.MajorTicks = -10:10:40;
            app.TemperatureSlider.ValueChangedFcn = createCallbackFcn(app, @TemperatureSliderValueChanged, true);
            app.TemperatureSlider.ValueChangingFcn = createCallbackFcn(app, @TemperatureSliderValueChanged, true);

            % Current Temp Label
            app.CurrentTempLabel = uilabel(panelGrid);
            app.CurrentTempLabel.Text = 'Current: 4.0 °C';
            app.CurrentTempLabel.FontWeight = 'bold';
            app.CurrentTempLabel.HorizontalAlignment = 'center';

            % Lamp
            lampLayout = uigridlayout(panelGrid, [1 2]);
            lampLayout.ColumnWidth = {35, '1x'};
            lampLayout.Padding = [0 0 0 0];
            app.Lamp = uilamp(lampLayout);
            app.Lamp.Color = [0.15 0.7 0.15];
            
            lampText = uilabel(lampLayout);
            lampText.Text = 'Safety Latch Status';
            lampText.FontWeight = 'bold';

            % Status Label
            app.StatusLabel = uilabel(panelGrid);
            app.StatusLabel.Text = 'VIABLE — 100%';
            app.StatusLabel.FontSize = 12;
            app.StatusLabel.FontWeight = 'bold';
            app.StatusLabel.FontColor = [0.0 0.5 0.0];
            app.StatusLabel.HorizontalAlignment = 'center';
            app.StatusLabel.WordWrap = 'on';

            % Info note
            infoLabel = uilabel(panelGrid);
            infoLabel.Text = 'Drag slider up (heat) to induce damage. Drag back down to observe that the spoilage latch permanently stays RED.';
            infoLabel.FontSize = 10;
            infoLabel.FontColor = [0.4 0.4 0.4];
            infoLabel.WordWrap = 'on';

            % Spacer
            uilabel(panelGrid, 'Text', '');

            % Reset Button
            app.ResetBatchButton = uibutton(panelGrid, 'push');
            app.ResetBatchButton.Text = 'Reset Batch';
            app.ResetBatchButton.FontWeight = 'bold';
            app.ResetBatchButton.BackgroundColor = [0.2 0.45 0.85];
            app.ResetBatchButton.FontColor = [1 1 1];
            app.ResetBatchButton.ButtonPushedFcn = createCallbackFcn(app, @ResetBatchButtonPushed, true);

            % Right Plot Container
            plotGrid = uigridlayout(app.GridLayout, [3 1]);
            plotGrid.RowHeight = {'1x', '1x', '1x'};
            plotGrid.Layout.Row = 1;
            plotGrid.Layout.Column = 2;

            % Axes 1: Temperature
            app.UIAxesTemp = uiaxes(plotGrid);
            app.UIAxesTemp.Title.String = 'Temperature Log (°C)';
            app.UIAxesTemp.YLabel.String = 'Temp (°C)';
            app.UIAxesTemp.Layout.Row = 1;
            app.UIAxesTemp.Layout.Column = 1;

            % Axes 2: Damage
            app.UIAxesDamage = uiaxes(plotGrid);
            app.UIAxesDamage.Title.String = 'Damage Points Log';
            app.UIAxesDamage.YLabel.String = 'Damage';
            app.UIAxesDamage.Layout.Row = 2;
            app.UIAxesDamage.Layout.Column = 1;

            % Axes 3: Viability
            app.UIAxesViability = uiaxes(plotGrid);
            app.UIAxesViability.Title.String = 'Viability (%)';
            app.UIAxesViability.YLabel.String = 'Viability %';
            app.UIAxesViability.XLabel.String = 'Step Count (minutes)';
            app.UIAxesViability.Layout.Row = 3;
            app.UIAxesViability.Layout.Column = 1;

            % Initialize state
            app.resetBatch();

            % Show figure
            app.UIFigure.Visible = 'on';
        end
    end

    % App creation and deletion
    methods (Access = public)

        % Construct app
        function app = ColdChainApp
            % Create UIFigure and components
            createComponents(app);

            % Register the app with App Designer
            if nargout == 0
                clear app
            end
        end

        % Code that executes before app deletion
        function delete(app)
            % Delete UIFigure when app is deleted
            delete(app.UIFigure)
        end
    end
end
